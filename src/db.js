let impl;
try {
  await import('node:sqlite');
  impl = await import('./db-sqlite.js');
} catch {
  impl = await import('./db-json.js');
}

export const {
  openDb, now, publicUser, createUser, userByEmail, userById, addCredits, spendCredits,
  setPlan, createSession, sessionUser, deleteSession, saveHistory, listHistory, getHistory,
  updateHistoryTitle, deleteHistory, countHistory, monthUsage, creditHistory, createOrder, upsertAdmin,
} = impl;
