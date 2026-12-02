/** The apps in Settings → Apps, by id. */
export const APP_IDS = ['calendar', 'spotify', 'finance', 'gmail', 'github', 'todo', 'history'] as const;
export type AppId = (typeof APP_IDS)[number];
