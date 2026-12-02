const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROME_PATH, headless: true});
  const output = fs.mkdtempSync(path.join(os.tmpdir(), 'hydrus-saved-searches-'));
  try {
    for(const width of [390, 1100]) {
      const context = await browser.newContext({viewport: {width, height: 844}, serviceWorkers: 'block'});
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      const queries = [], autocomplete = [], errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.addInitScript(() => {
        if(localStorage.getItem('hydrus-web-1_hydrusApiUrl')) return;
        localStorage.setItem('hydrus-web-1_hydrusApiUrl', 'http://hydrus.test');
        localStorage.setItem('hydrus-web-1_hydrusApiKey', 'fixture-key');
        localStorage.setItem('hydrus-web-1_appSettings', JSON.stringify({version: 1, sendViews: false}));
      });
      await page.route('http://hydrus.test/**', async route => {
        const url = new URL(route.request().url());
        let value = {};
        if(url.pathname === '/api_version') value = {version: 89, hydrus_version: 641};
        if(url.pathname === '/get_services') value = {services: {tag: {service_key: 'tag', name: 'my tags', type: 5}}};
        if(url.pathname === '/get_files/search_files') {queries.push(JSON.parse(url.searchParams.get('tags'))); value = {file_ids: []};}
        if(url.pathname === '/add_tags/search_tags') {autocomplete.push(url.searchParams.get('search')); value = {tags: []};}
        await route.fulfill({json: value, headers: {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*'}});
      });
      const original = ['artist:alice', ['blue', 'green'], '-nsfw', 'system:width > 500'];
      const goto = async tags => {
        await page.goto('http://127.0.0.1:8192/?tags=' + encodeURIComponent(JSON.stringify(tags)));
        await page.waitForFunction(() => !document.querySelector('.search-progress-bar'));
      };
      const openManager = async () => {
        await page.getByRole('button', {name: /Saved searches \/ Save current/}).click();
        return page.getByRole('dialog', {name: 'Saved searches', exact: true});
      };
      await goto(original);
      let dialog = await openManager();
      await dialog.getByRole('textbox', {name: 'Search name', exact: true}).fill('Portrait collection');
      await dialog.getByRole('textbox', {name: 'Shortcut prefix (optional)', exact: true}).fill('portraits');
      await dialog.getByRole('button', {name: 'Save search', exact: true}).click();
      await dialog.getByText('Saved as saved:portraits', {exact: true}).waitFor();
      await dialog.locator('mat-dialog-content').evaluate(content => content.scrollTop = 0);
      await page.screenshot({path: path.join(output, `manager-${width}.png`)});
      await dialog.getByRole('button', {name: 'Close', exact: true}).click();
      await dialog.waitFor({state: 'detached'});
      const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('hydrus-web-1_savedSearchesV1')));
      assert.deepEqual(stored[0].tags, original);
      assert.equal(typeof stored[0].context.sort.sortType, 'number');
      await goto([]);
      const input = page.locator('app-browse app-tag-input input').first();
      await input.fill('saved:port');
      await page.getByRole('option', {name: /Portrait collection.*saved:portraits/}).click();
      assert.equal(await input.inputValue(), '');
      await page.getByRole('button', {name: 'Search', exact: true}).click();
      await page.waitForFunction(() => !document.querySelector('.search-progress-bar'));
      assert.deepEqual(queries.at(-1), original);
      assert(!autocomplete.some(search => search?.startsWith('saved:')), 'Saved prefixes must not be sent to tag autocomplete');
      await goto([['saved:portraits', 'other:tag']]);
      assert.deepEqual(queries.at(-1), original.map(clause => [...(Array.isArray(clause) ? clause : [clause]), 'other:tag']));
      await goto([]);
      await page.locator('app-browse app-tag-input .mat-mdc-form-field-icon-suffix button').first().click();
      await page.getByRole('menuitem', {name: 'OR Search', exact: true}).click();
      const orDialog = page.getByRole('dialog', {name: 'Add OR Search', exact: true});
      const orInput = orDialog.locator('app-tag-input input');
      await orInput.fill('saved:port');
      await page.getByRole('option', {name: /Portrait collection.*saved:portraits/}).click();
      await orInput.fill('other:tag');
      await orInput.press('Enter');
      await orDialog.getByRole('button', {name: 'Add', exact: true}).click();
      await orDialog.waitFor({state: 'detached'});
      await page.getByRole('button', {name: 'Search', exact: true}).click();
      await page.waitForFunction(() => !document.querySelector('.search-progress-bar'));
      assert.deepEqual(queries.at(-1), original.map(clause => [...(Array.isArray(clause) ? clause : [clause]), 'other:tag']));
      dialog = await openManager();
      await dialog.getByRole('button', {name: 'Edit Portrait collection', exact: true}).click();
      await dialog.getByRole('textbox', {name: 'Search name', exact: true}).fill('Portraits renamed');
      await dialog.getByRole('textbox', {name: 'Shortcut prefix (optional)', exact: true}).fill('portraits-v2');
      await dialog.getByRole('button', {name: 'Update saved search', exact: true}).click();
      await dialog.getByText('Saved as saved:portraits-v2', {exact: true}).waitFor();
      await dialog.getByRole('button', {name: 'Close', exact: true}).click();
      await dialog.waitFor({state: 'detached'});
      await goto(['hydrus-web:saved-search:' + stored[0].id]);
      assert.deepEqual(queries.at(-1), original, 'Stable references survive renamed prefixes');
      await goto(['rating:safe']);
      dialog = await openManager();
      await dialog.getByRole('button', {name: 'Add Portraits renamed to search', exact: true}).click();
      await dialog.waitFor({state: 'detached'});
      await page.waitForFunction(() => !document.querySelector('.search-progress-bar'));
      assert.deepEqual(queries.at(-1), ['rating:safe', ...original]);
      dialog = await openManager();
      await dialog.getByRole('button', {name: 'Load Portraits renamed', exact: true}).click();
      await dialog.waitFor({state: 'detached'});
      assert.deepEqual(queries.at(-1), original, 'Load replaces the query with its stored predicates');
      dialog = await openManager();
      await dialog.getByRole('button', {name: 'Delete Portraits renamed', exact: true}).click();
      await dialog.getByText('No saved searches yet.', {exact: true}).waitFor();
      assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('hydrus-web-1_savedSearchesV1'))), []);
      assert.deepEqual(errors, []);
      await context.close();
    }
    console.log(`PASS saved-query persistence, autocomplete, exact AND/OR/predicate restoration, OR composition, stable references, Add, Load, rename, delete, and mobile/desktop UI. Screenshots: ${output}`);
  } finally {await browser.close();}
})().catch(error => {console.error(error); process.exit(1);});
