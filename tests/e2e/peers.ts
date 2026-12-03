import { test as base, type BrowserContext, type Page } from "@playwright/test";

export const test = base.extend<{ newPeer: () => Promise<Page> }>({
  newPeer: async ({ browser, baseURL }, use) => {
    const contexts: BrowserContext[] = [];
    try {
      await use(async () => {
        const context = await browser.newContext({ baseURL });
        contexts.push(context);
        return context.newPage();
      });
    } finally {
      await Promise.all(contexts.map((context) => context.close()));
    }
  },
});
