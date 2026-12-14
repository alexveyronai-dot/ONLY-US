import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  // Keep browser tests independent from Supabase availability and real accounts.
  await page.route("https://esm.sh/@supabase/supabase-js@2", route =>
    route.fulfill({
      status: 200,
      contentType: "text/javascript",
      body: `
        export function createClient() {
          return {
            auth: {
              getSession: async () => ({ data: { session: null }, error: null }),
              onAuthStateChange: () => ({
                data: { subscription: { unsubscribe() {} } }
              })
            }
          };
        }
      `
    })
  );
});

test("loads the app shell and shows the signed-out gate", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));

  await page.goto("./");
  await expect(page).toHaveTitle("ONLY US");
  await expect(page.locator("#authGate")).toBeVisible();
  await expect(page.locator("#appShell")).toBeHidden();
  await expect(page.locator("#authGateTitle")).toHaveText("ONLY US");
  await expect(page.locator("#authEmail")).toBeVisible();
  await expect(page.locator("#authPassword")).toBeVisible();

  expect(pageErrors).toEqual([]);
});

test("loads core shell assets under the GitHub Pages subpath", async ({ page }) => {
  const failedAssets = [];
  page.on("requestfailed", request => {
    if (["document", "stylesheet", "script"].includes(request.resourceType())) {
      failedAssets.push(request.url());
    }
  });

  await page.goto("./");
  await expect(page.locator("#authGate")).toBeVisible();
  await expect(page.locator('link[rel="stylesheet"]')).toHaveAttribute("href", "./style.css");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "./manifest.webmanifest");
  expect(failedAssets).toEqual([]);
});

test("registers the service worker with the expected subpath scope", async ({ page, context }) => {
  await page.goto("./");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });

  const registration = await page.evaluate(() => {
    const item = navigator.serviceWorker.controller;
    return navigator.serviceWorker.getRegistration().then(reg => ({
      scope: reg?.scope,
      scriptURL: reg?.active?.scriptURL,
      controller: Boolean(item)
    }));
  });

  expect(registration.scope).toBe("http://127.0.0.1:4173/ONLY-US/");
  expect(registration.scriptURL).toBe("http://127.0.0.1:4173/ONLY-US/sw.js");
  expect(registration.controller).toBeTruthy();
  expect(await context.serviceWorkers()).toHaveLength(1);
});


test("chat screen exposes the redesigned recording and attachment surfaces", async ({ page }) => {
  await page.goto("./");
  await expect(page.locator("#view-chat")).toHaveClass(/chat-redesign-v1/);
  await expect(page.locator("#recordModeToggle")).toHaveAccessibleName(/Переключить тип записи/);
  await expect(page.locator("#recordButton")).toHaveAccessibleName(/Начать или остановить запись/);
  await expect(page.locator("#attachmentPreview")).toBeAttached();
  await expect(page.locator("#messageForm")).toHaveClass(/chat-composer/);
  await expect(page.locator("#audioCallButton")).toBeAttached();
  await expect(page.locator("#videoCallButton")).toBeAttached();
});

test("recording flow keeps an explicit preview, send, retake and remove step", async ({ page, request }) => {
  const response = await request.get("./app.js");
  expect(response.ok()).toBeTruthy();
  const source = await response.text();

  expect(source).toContain('renderAttachmentPreview(selectedAttachment,{recorded:true})');
  expect(source).toContain('send.textContent="Отправить"');
  expect(source).toContain('retake.textContent="Перезаписать"');
  expect(source).toContain('cancel.textContent=recorded?"Удалить запись":"Убрать файл"');
  expect(source).toContain('recorder.onerror=event=>');
  expect(source).toContain('function stopRecordingStream()');
  expect(source).toContain('const mode=recordingMode;');
  expect(source).toContain('if(recordingStarting||activeRecorder?.state==="recording"||selectedAttachment)return;');
  expect(source).toContain('resetRecordingControls();');
  expect(source).not.toContain('· отправляю…');
  expect(source).not.toContain('$("messageForm").requestSubmit();\n      $("recordButton").textContent="Записать";');
});
