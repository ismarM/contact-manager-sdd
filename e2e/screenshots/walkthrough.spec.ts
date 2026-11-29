import { type Page, test } from '@playwright/test';
import { signIn } from '../tests/support/auth';

// Počasen pregled glavnih funkcionalnosti (Ana Novak, lastnica) z napisi na zaslonu in vidnim kazalcem.
// Zaporedje in premori so namerno počasni, da se gledalec sproti sprošča; skupno okoli 5 minut.
const COMPANY = 'Kartoteka d.o.o.';
const FRIENDS = 'Družina in prijatelji';

const OVERLAY = `
(() => {
  const mount = () => {
    if (document.getElementById('demo-cursor')) return;
    const cursor = document.createElement('div');
    cursor.id = 'demo-cursor';
    cursor.style.cssText = 'position:fixed;z-index:2147483647;width:22px;height:22px;border-radius:50%;' +
      'background:rgba(239,68,68,.55);border:2px solid #fff;box-shadow:0 0 0 2px rgba(239,68,68,.8);' +
      'pointer-events:none;left:-40px;top:-40px;transform:translate(-50%,-50%);transition:left .35s,top .35s';
    const cap = document.createElement('div');
    cap.id = 'demo-caption';
    cap.style.cssText = 'position:fixed;z-index:2147483646;left:50%;bottom:22px;transform:translateX(-50%);' +
      'max-width:80%;padding:12px 22px;border-radius:10px;background:rgba(15,23,42,.92);color:#fff;' +
      'font:600 20px system-ui,sans-serif;text-align:center;pointer-events:none;display:none';
    document.documentElement.append(cursor, cap);
    const saved = sessionStorage.getItem('demo-caption');
    if (saved) { cap.textContent = saved; cap.style.display = 'block'; }
    addEventListener('mousemove', (e) => { cursor.style.left = e.clientX + 'px'; cursor.style.top = e.clientY + 'px'; }, true);
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', mount); else mount();
})();
`;

async function caption(page: Page, text: string) {
  console.log(new Date().toISOString().slice(11, 19), text);
  await page.evaluate((value) => {
    sessionStorage.setItem('demo-caption', value);
    const el = document.getElementById('demo-caption');
    if (el) {
      el.textContent = value;
      el.style.display = value ? 'block' : 'none';
    }
  }, text);
}

/** Premor, da gledalec prebere napis in zaslon. */
const beat = (page: Page, ms = 2500) => page.waitForTimeout(ms);

async function scene(page: Page, text: string, ms = 3500) {
  await caption(page, text);
  await beat(page, ms);
}

async function slowScroll(page: Page, to: number, steps = 12) {
  const from = await page.evaluate(() => window.scrollY);
  for (let i = 1; i <= steps; i++) {
    await page.evaluate((y) => window.scrollTo(0, y), from + ((to - from) * i) / steps);
    await page.waitForTimeout(180);
  }
}

async function type(page: Page, locator: ReturnType<Page['getByRole']>, text: string) {
  await locator.click();
  await locator.pressSequentially(text, { delay: 140 });
}

test('pregled glavnih funkcionalnosti', async ({ page }) => {
  await page.addInitScript(OVERLAY);

  // 1. Prijava
  await page.goto('/login');
  await scene(
    page,
    'Contact Manager: skupinski imenik kontaktov. Prijava z Googlom ali z e-naslovom in geslom.',
    5000,
  );
  await signIn(page, { name: 'Ana Novak', email: 'ana@demo.si' });
  await page.getByRole('heading', { level: 1, name: /^(Skupine|Groups)$/ }).waitFor();
  await scene(page, 'Pregled skupin: Ana je lastnica ene skupine in članica druge.', 5000);

  // 2. Kontakti v skupini
  await page.getByRole('link', { name: COMPANY, exact: true }).click();
  await page.waitForURL(/\/groups\/[^/]+\/contacts/);
  const group = /\/groups\/([^/]+)/.exec(page.url())![1];
  await scene(
    page,
    'Seznam kontaktov skupine, razvrščen po priimku, s stranskim menijem za vse funkcije skupine.',
    6000,
  );
  await page.mouse.move(640, 400);
  await slowScroll(page, 500);
  await beat(page, 1500);
  await slowScroll(page, 0);

  // 3. Iskanje
  const search = page.getByRole('searchbox').first();
  await caption(page, 'Iskanje po kontaktih med tipkanjem.');
  await type(page, search, 'Nina');
  await beat(page, 4000);
  await caption(page, 'Filtri in iskanje skupaj: najdeni so samo ustrezni kontakti.');
  await beat(page, 3000);
  await search.fill('');
  await beat(page, 1500);

  // 4. Podrobnosti kontakta
  await page.getByRole('link', { name: /Nina/ }).first().click();
  await page.waitForURL(new RegExp(`/groups/${group}/contacts/[^/]+$`));
  await scene(page, 'Kontakt: osnovni podatki, atributi in značke.', 5000);
  await slowScroll(page, 450, 10);
  await scene(
    page,
    'Dodatni atributi skupine, povezave, slike in zemljevid so del kartice kontakta.',
    5000,
  );
  await slowScroll(page, 0, 8);
  await page.goto(`${page.url()}/history`);
  await scene(
    page,
    'Zgodovina kontakta: kdo je kaj spremenil, s primerjavo različic in povrnitvijo.',
    6000,
  );

  // 5. Nov kontakt
  await page.goto(`/groups/${group}/contacts`);
  await beat(page, 1500);
  await caption(page, 'Ustvarjanje novega kontakta.');
  await page.getByRole('main').getByRole('link', { name: 'Nov kontakt' }).first().click();
  await beat(page, 2000);
  await type(page, page.getByRole('textbox', { name: 'Ime', exact: true }), 'Katja');
  await type(page, page.getByRole('textbox', { name: 'Priimek' }), 'Zajc');
  await type(page, page.getByRole('textbox', { name: 'E-naslov' }), 'katja.zajc@primer.si');
  await beat(page, 1500);
  await caption(page, 'Značke dodamo z Enter.');
  const tags = page.getByRole('combobox', { name: 'Dodaj značko' });
  await type(page, tags, 'konferenca');
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { level: 1 }).click();
  await beat(page, 2000);
  await page.getByRole('button', { name: 'Shrani kontakt' }).click();
  await page.getByRole('heading', { level: 2, name: 'Katja Zajc' }).waitFor();
  await scene(page, 'Kontakt je shranjen; vsaka sprememba se zapiše v revizijsko sled.', 5000);

  // 6. Množično urejanje
  await page.goto(`/groups/${group}/contacts`);
  await beat(page, 1500);
  const boxes = page.getByRole('main').getByRole('checkbox');
  await caption(page, 'Izbira več kontaktov za množično urejanje.');
  for (const i of [1, 2, 3]) {
    await boxes.nth(i).check();
    await beat(page, 900);
  }
  await beat(page, 2000);
  await page.getByRole('button', { name: 'Uredi izbrane' }).click();
  await scene(
    page,
    'Množično urejanje: na vseh izbranih naenkrat dodamo ali odstranimo značke in atribute.',
    6000,
  );
  await page.keyboard.press('Escape');
  await beat(page, 1000);

  // 7. Revizijska sled
  await page.goto(`/groups/${group}/audit`);
  await scene(
    page,
    'Revizijska sled skupine: popoln pregled vseh sprememb po uporabnikih in časih.',
    6000,
  );

  // 8. Člani in povabila
  await page.goto(`/groups/${group}/settings`);
  await page.getByRole('main').getByText('Cvetka Zupan').first().waitFor();
  await scene(page, 'Nastavitve skupine: člani z vlogami lastnik, urednik in bralec.', 5000);
  await slowScroll(page, 450, 10);
  await scene(page, 'Čakajoča povabila: nove člane povabimo po e-naslovu.', 5000);
  await page.goto('/invitations');
  await page.getByRole('list', { name: 'Prejeta povabila' }).waitFor();
  await scene(page, 'Prejeta povabila: uporabnik jih sprejme ali zavrne.', 5000);

  // 9. Dvojniki
  await page.goto('/');
  await page.getByRole('link', { name: FRIENDS, exact: true }).click();
  await page.waitForURL(/\/groups\/[^/]+\/contacts/);
  const friends = /\/groups\/([^/]+)/.exec(page.url())![1];
  await page.goto(`/groups/${friends}/duplicates`);
  await beat(page, 1500);
  await caption(page, 'Iskanje dvojnikov v skupini.');
  await page.getByRole('button', { name: 'Poišči dvojnike' }).click();
  await beat(page, 4000);
  await page
    .getByRole('main')
    .getByRole('button', { name: /Primerjaj/ })
    .first()
    .click();
  await scene(page, 'Primerjava dvojnikov polje za poljem, nato združitev v en kontakt.', 7000);

  // 10. Račun, API ključi
  await page.goto('/account');
  await scene(page, 'Moj račun: profil, jezik in izbira barve.', 5000);
  await page
    .getByRole('heading', { name: 'Prijavne metode', exact: true, level: 2 })
    .scrollIntoViewIfNeeded();
  await scene(page, 'Prijavne metode: Google ali e-naslov z geslom.', 4500);
  await page
    .getByRole('heading', { name: 'API ključi', exact: true, level: 2 })
    .scrollIntoViewIfNeeded();
  await scene(page, 'API ključi za dostop do imenika iz drugih programov.', 5000);
  await page.goto('/api-docs');
  await scene(page, 'Dokumentacija REST vmesnika (OpenAPI).', 6000);

  await page.goto('/');
  await scene(page, 'Konec predstavitve.', 3000);
  await page.close();
});
