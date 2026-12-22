const { chromium } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createServer } = require('./server');
const root = path.resolve(__dirname, '..');

async function main() {
  const server = createServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  let browser;
  try {
    browser = await chromium.launch();
    const page = await browser.newPage();
    const base = `http://127.0.0.1:${server.address().port}/`;
    async function extract(file, selectors) {
      await page.goto(base + file);
      return page.evaluate(selectors => selectors.map(selector => {
        const element = document.querySelector(selector);
        if (!element) throw new Error(`Missing PDF section: ${selector}`);
        const copy = element.cloneNode(true);
        copy.querySelectorAll('.back-link,a[download],.detail-summary').forEach(node => node.remove());
        if (selector === '.detail-hero') {
          const repository = copy.querySelector('.detail-meta .github-link');
          if (repository) {
            const previousContainer = repository.parentElement;
            copy.querySelector('.detail-team').after(repository);
            previousContainer.remove();
          }
        }
        if (selector === '#about') {
          const person = copy.querySelector('.about-person');
          const name = document.createElement('h1');
          name.className = 'pdf-name';
          name.textContent = person.querySelector('h3').textContent;
          person.querySelector('h3').remove();
          const profileHeading = document.createElement('div');
          profileHeading.className = 'pdf-profile-heading';
          profileHeading.append(name, person.querySelector('p'));
          copy.querySelector('.section-top').replaceWith(profileHeading);

          const linkedIn = document.querySelector('#contact a[href*="linkedin.com"]').cloneNode(true);
          const email = document.querySelector('#contact a[href^="mailto:"]').cloneNode(true);
          email.textContent = email.getAttribute('href').slice('mailto:'.length);
          const links = document.createElement('div');
          links.className = 'pdf-profile-links';
          links.append(person.querySelector('a'), linkedIn, email);
          const envelope = document.createElement('span');
          envelope.className = 'pdf-email-icon';
          envelope.setAttribute('aria-hidden', 'true');
          envelope.innerHTML = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.25"><rect x="1.75" y="3.5" width="12.5" height="9" rx="1"/><path d="m2 4.5 6 4.25 6-4.25"/></svg>';
          email.prepend(envelope);
          person.append(links);
        }
        return copy.outerHTML;
      }), selectors);
    }
    const [about, projects] = await extract('index.html', ['#about', '#projects']);
    const details = [];
    for (const file of ['entrydsm.html', 'hear.html', 'modev.html']) {
      const [hero, article] = await extract(file, ['.detail-hero', '.article']);
      details.push(`<section class="pdf-project">${hero}${article}</section>`);
    }
    const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><base href="${base}"><title>국승리 포트폴리오</title><link rel="stylesheet" href="styles.css"><link rel="stylesheet" href="pdf.css"></head><body><main>${about}${projects}${details.join('')}</main></body></html>`;
    await fs.mkdir(path.join(root, 'output'), { recursive: true });
    await page.setContent(html, { waitUntil: 'networkidle' });
    await page.evaluate(async () => {
      document.querySelectorAll('.article').forEach(article => {
        let section;
        [...article.children].forEach(element => {
          if (element.tagName === 'H2') {
            section = document.createElement('section');
            section.className = 'pdf-section';
            article.insertBefore(section, element);
          }
          if (section) section.appendChild(element);
        });
      });
      await document.fonts.ready;
      await Promise.all([...document.images].map(async image => {
        image.loading = 'eager';
        await image.decode();
      }));
      // Source IDs repeat across project pages; the combined PDF uses external links.
      document.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'));
      document.querySelectorAll('a[href]').forEach(link => {
        const href = link.getAttribute('href');
        if (!/^(https?:|mailto:)/.test(href)) link.href = new URL(href, 'https://kusuri12-09.github.io/my-portfolio/').href;
      });
    });
    const output = path.join(root, 'output', '국승리-포트폴리오.pdf');
    await page.pdf({ path: output, format: 'A4', printBackground: true, preferCSSPageSize: true });
    await fs.copyFile(output, path.join(root, 'assets', 'portfolio.pdf'));
    console.log(output);
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
