const TelegramBot = require('node-telegram-bot-api');
const fs = require('fs');
const path = require('path');
const { google } = require('googleapis');

const token = process.env.TELEGRAM_BOT_TOKEN;
const dataFilePath = path.join(__dirname, 'data.json');
const reportsDir = path.join(__dirname, 'reports');
const sheetsEnabled = Boolean(
  process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL &&
    process.env.GOOGLE_PRIVATE_KEY &&
    process.env.GOOGLE_SHEET_ID
);

const workers = [
  'Лисовский Сергей Викторович',
  'Мясоедов Юрий Андреевич',
  'Рогачев Дмитрий Алексеевич',
  'Бедрин Алексей Алексеевич',
  'Давидюк Денис Владимирович',
  'Подгорный Максим Александрович',
  'Саламатов Серик Бейсекбаевич',
  'Молдабаев Нурсултан Серикулы',
];

const workTypes = [
  'Монтаж кронштейнов',
  'Монтаж ветрозащты',
  'Монтаж пароизоляции',
  'Монтаж минваты 100 мм',
  'Монтаж минваты 50 мм',
  'Демонтаж фасада',
  'Монтаж подсистемы',
  'Монтаж кассет фасадных',
  'Монтаж пожарной отсечки',
  'Монтаж откосов',
];

const sessions = {};

if (!token) {
  console.error('Ошибка: не найден TELEGRAM_BOT_TOKEN в переменных окружения.');
  console.error('Добавь токен и запусти снова.');
  process.exit(1);
}

const bot = new TelegramBot(token, { polling: true });

function ensureReportsDir() {
  if (!fs.existsSync(reportsDir)) {
    fs.mkdirSync(reportsDir, { recursive: true });
  }
}

function formatDateParts(dateInput) {
  const date = new Date(dateInput);
  const day = date.toISOString().slice(0, 10);
  const month = day.slice(0, 7);
  return { day, month };
}

function appendToCsv(filePath, row) {
  const escaped = row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(',');
  const line = `${escaped}\n`;
  const hasFile = fs.existsSync(filePath);
  if (!hasFile) {
    fs.writeFileSync(
      filePath,
      '"date","periodStart","periodDays","workers","workType","area"\n',
      'utf8'
    );
  }
  fs.appendFileSync(filePath, line, 'utf8');
}

function getPeriodStartIso(dateIso, periodDays) {
  const days = Number(periodDays) > 0 ? Number(periodDays) : 1;
  const date = new Date(dateIso);
  date.setUTCDate(date.getUTCDate() - (days - 1));
  return date.toISOString();
}

function saveCsvReports(record) {
  ensureReportsDir();
  const { day, month } = formatDateParts(record.date);
  const dailyFile = path.join(reportsDir, `${day}.csv`);
  const monthlyFile = path.join(reportsDir, `${month}.csv`);
  const workersText = record.workers.join(' | ');

  appendToCsv(dailyFile, [
    record.date,
    record.periodStart,
    record.periodDays,
    workersText,
    record.workType,
    record.area,
  ]);
  appendToCsv(monthlyFile, [
    record.date,
    record.periodStart,
    record.periodDays,
    workersText,
    record.workType,
    record.area,
  ]);
}

function getGoogleSheetsClient() {
  if (!sheetsEnabled) {
    return null;
  }

  const auth = new google.auth.JWT({
    email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, '\n'),
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });

  return google.sheets({ version: 'v4', auth });
}

async function appendToGoogleSheet(record) {
  if (!sheetsEnabled) {
    return;
  }

  try {
    const sheets = getGoogleSheetsClient();
    await sheets.spreadsheets.values.append({
      spreadsheetId: process.env.GOOGLE_SHEET_ID,
      range: 'Лист1!A:F',
      valueInputOption: 'RAW',
      requestBody: {
        values: [[
          record.date,
          record.periodStart,
          record.periodDays,
          record.workers.join(', '),
          record.workType,
          record.area,
        ]],
      },
    });
  } catch (error) {
    console.error('Ошибка записи в Google Sheets:', error.message);
  }
}

function summarize(records) {
  if (!records.length) {
    return 'Записей нет.';
  }

  const totalArea = records.reduce((sum, item) => sum + Number(item.area || 0), 0);
  const periodStarts = records.map((item) => new Date(item.periodStart || getPeriodStartIso(item.date, item.periodDays || 1)));
  const periodEnds = records.map((item) => new Date(item.date));
  const minStart = new Date(Math.min(...periodStarts.map((d) => d.getTime()))).toISOString().slice(0, 10);
  const maxEnd = new Date(Math.max(...periodEnds.map((d) => d.getTime()))).toISOString().slice(0, 10);
  const workerTotals = {};

  records.forEach((item) => {
    const workersList = Array.isArray(item.workers)
      ? item.workers
      : item.worker
        ? [item.worker]
        : [];

    if (!workersList.length) {
      return;
    }

    const share = Number(item.area || 0) / workersList.length;
    workersList.forEach((name) => {
      workerTotals[name] = (workerTotals[name] || 0) + share;
    });
  });

  const perWorkerLines = Object.entries(workerTotals)
    .sort((a, b) => b[1] - a[1])
    .map(([name, value]) => `- ${name}: ${value.toFixed(2)} м2`);

  return `Записей: ${records.length}\nОбщая квадратура: ${totalArea} м2\nПериод выполнения: ${minStart} -> ${maxEnd}\n\nПо сотрудникам:\n${perWorkerLines.join('\n')}`;
}

function isSameDay(dateIso, day) {
  return String(dateIso).slice(0, 10) === day;
}

function isSameMonth(dateIso, month) {
  return String(dateIso).slice(0, 7) === month;
}

function readRecords() {
  if (!fs.existsSync(dataFilePath)) {
    return [];
  }

  try {
    const raw = fs.readFileSync(dataFilePath, 'utf8');
    return raw ? JSON.parse(raw) : [];
  } catch (error) {
    console.error('Не удалось прочитать data.json:', error.message);
    return [];
  }
}

function writeRecords(records) {
  fs.writeFileSync(dataFilePath, JSON.stringify(records, null, 2), 'utf8');
}

function askWorker(chatId) {
  sessions[chatId] = { step: 'worker', workers: [] };

  bot.sendMessage(chatId, 'Выбирай сотрудников по одному. Когда закончишь, нажми "Готово".', {
    reply_markup: {
      keyboard: [...workers.map((name) => [name]), ['Готово']],
      resize_keyboard: true,
      one_time_keyboard: false,
    },
  });
}

function askWorkType(chatId) {
  bot.sendMessage(chatId, 'Выбери вид работ:', {
    reply_markup: {
      keyboard: workTypes.map((item) => [item]),
      resize_keyboard: true,
      one_time_keyboard: true,
    },
  });
}

function askArea(chatId) {
  bot.sendMessage(chatId, 'Введи квадратуру (например: 42.5):', {
    reply_markup: {
      remove_keyboard: true,
    },
  });
}

function askPeriodDays(chatId) {
  bot.sendMessage(chatId, 'За сколько дней выполнен этот объем? Введи число (например: 3).');
}

async function saveRecord(chatId) {
  const session = sessions[chatId];

  const record = {
    date: new Date().toISOString(),
    periodStart: getPeriodStartIso(new Date().toISOString(), session.periodDays),
    periodDays: session.periodDays,
    workers: session.workers,
    workType: session.workType,
    area: session.area,
  };

  const records = readRecords();
  records.push(record);
  writeRecords(records);
  saveCsvReports(record);
  await appendToGoogleSheet(record);

  delete sessions[chatId];

  bot.sendMessage(
    chatId,
    `Сохранено:\nФИО: ${record.workers.join(', ')}\nВид работ: ${record.workType}\nОбщая квадратура: ${record.area} м2\nНа человека: ${(record.area / record.workers.length).toFixed(2)} м2\nЗа период: ${record.periodStart.slice(0, 10)} -> ${record.date.slice(0, 10)} (${record.periodDays} дн.)`
  );
}

bot.on('message', (msg) => {
  const chatId = msg.chat.id;
  const userText = (msg.text || '').trim();
  const session = sessions[chatId];

  if (userText === '/start') {
    bot.sendMessage(
      chatId,
      'Бот учета объемов работ.\n/add - добавить запись\n/day - отчет за сегодня\n/month - отчет за текущий месяц\n/list - списки ФИО и работ\n(при добавлении укажи, за сколько дней выполнен объем)'
    );
    return;
  }

  if (userText === '/add') {
    askWorker(chatId);
    return;
  }

  if (userText === '/list') {
    bot.sendMessage(
      chatId,
      `Сотрудники:\n- ${workers.join('\n- ')}\n\nВиды работ:\n- ${workTypes.join('\n- ')}`
    );
    return;
  }

  if (userText === '/day') {
    const today = new Date().toISOString().slice(0, 10);
    const records = readRecords().filter((item) => isSameDay(item.date, today));
    bot.sendMessage(chatId, `Отчет за ${today}\n${summarize(records)}`);
    return;
  }

  if (userText === '/month') {
    const month = new Date().toISOString().slice(0, 7);
    const records = readRecords().filter((item) => isSameMonth(item.date, month));
    bot.sendMessage(chatId, `Отчет за ${month}\n${summarize(records)}`);
    return;
  }

  if (!session) {
    bot.sendMessage(chatId, 'Напиши /add чтобы добавить запись или /list чтобы посмотреть списки.');
    return;
  }

  if (session.step === 'worker') {
    if (userText === 'Готово') {
      if (!session.workers.length) {
        bot.sendMessage(chatId, 'Сначала выбери хотя бы одного сотрудника.');
        return;
      }

      session.step = 'workType';
      askWorkType(chatId);
      return;
    }

    if (!workers.includes(userText)) {
      bot.sendMessage(chatId, 'Выбери ФИО кнопкой из списка или нажми "Готово".');
      return;
    }

    if (session.workers.includes(userText)) {
      bot.sendMessage(chatId, `Сотрудник уже добавлен: ${userText}`);
      return;
    }

    session.workers.push(userText);
    bot.sendMessage(chatId, `Добавлено: ${userText}\nВыбрано: ${session.workers.join(', ')}`);
    return;
  }

  if (session.step === 'workType') {
    if (!workTypes.includes(userText)) {
      bot.sendMessage(chatId, 'Выбери вид работ кнопкой из списка.');
      return;
    }

    session.workType = userText;
    session.step = 'area';
    askArea(chatId);
    return;
  }

  if (session.step === 'area') {
    const area = Number(userText.replace(',', '.'));
    if (!Number.isFinite(area) || area <= 0) {
      bot.sendMessage(chatId, 'Квадратура должна быть числом больше 0. Попробуй еще раз.');
      return;
    }

    session.area = area;
    session.step = 'periodDays';
    askPeriodDays(chatId);
    return;
  }

  if (session.step === 'periodDays') {
    const periodDays = Number(userText);
    if (!Number.isInteger(periodDays) || periodDays <= 0) {
      bot.sendMessage(chatId, 'Введите целое число дней, например: 1, 2, 3.');
      return;
    }

    session.periodDays = periodDays;
    saveRecord(chatId).catch((error) => {
      console.error('Ошибка сохранения записи:', error.message);
      bot.sendMessage(chatId, 'Не удалось сохранить запись. Попробуй еще раз.');
    });
  }
});

console.log('Бот учета работ запущен...');
