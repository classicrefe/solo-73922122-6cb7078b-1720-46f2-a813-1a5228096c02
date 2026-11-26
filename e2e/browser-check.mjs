// 真实浏览器自检：试走嵌套反复、各层遍次、尾句、循环双向回绕、退出后续翻、非法换谱保留、
// 尾句互换（写回 JSON / 当前页与循环跟随 / 刷新后恢复）。
// 用法：node e2e/browser-check.mjs [baseURL]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:8099';
const SHOT_DIR = new URL('../selfcheck-screenshots/', import.meta.url).pathname;
mkdirSync(SHOT_DIR, { recursive: true });

const steps = [];
function check(name, cond, extra = '') {
  steps.push({ name, ok: !!cond, extra });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) process.exitCode = 1;
}

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PW_EXECUTABLE || undefined,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
page.on('pageerror', (err) => check('页面无未捕获异常', false, String(err)));
page.on('console', (msg) => {
  if (msg.type() === 'error') console.log('  [browser console.error]', msg.text());
});

const tid = (id) => page.getByTestId(id);
const pos = async () => (await tid('position-label').innerText()).replace(/\s+/g, ' ').trim();
const measureNo = async () => (await tid('current-measure-no').innerText()).trim();

// Playwright 的点击前自动滚动可能移动窗口（测试工具行为，真实点击不会）；
// 截图前把窗口复位到顶部，保证证据图完整显示页头。
const shot = async (name) => {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(120);
  await page.screenshot({ path: `${SHOT_DIR}${name}`, fullPage: false });
};

try {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid="stage"]');

  check('首屏标题为嵌套反复示例曲', (await tid('score-title').innerText()).includes('嵌套反复示例曲'));
  check('首屏位置 1/16', /1 \/ 16/.test(await pos()), await pos());
  check('首屏第 1 小节', (await measureNo()) === '1');
  check('演奏顺序共 16 行', (await tid('seq-row').count()) === 16);
  await shot("01-initial.png");

  // ---- 逐页走反复 ----
  await tid('btn-next').click();
  check('#2 第2小节', (await measureNo()) === '2');
  check('#2 外层第1遍徽标', (await tid('pass-badges').innerText()).includes('A 段（外层） · 第 1/2 遍'));

  await tid('btn-next').click();
  check('#3 第3小节', (await measureNo()) === '3');
  let badges = await tid('pass-badges').innerText();
  check('#3 同时显示外层1/2、内层1/2', badges.includes('第 1/2 遍') && badges.includes('B 句（内层）'));
  await shot("02-pass-badges.png");

  await tid('btn-next').click();
  check('#4 第4小节(第一尾句)', (await measureNo()) === '4');
  check('#4 尾句徽标=第一尾句', (await tid('ending-badge').innerText()).includes('第一尾句'));

  // 走到 #10：外层第2遍中的第一个 m3，内层必须重置为第1遍
  for (let i = 0; i < 6; i += 1) await tid('btn-next').click();
  check('到达 #10', /10 \/ 16/.test(await pos()), await pos());
  check('#10 仍是第3小节', (await measureNo()) === '3');
  badges = await tid('pass-badges').innerText();
  check('#10 外层第2遍', badges.includes('A 段（外层） · 第 2/2 遍'));
  check('#10 内层重置为第1遍', badges.includes('B 句（内层） · 第 1/2 遍'));
  await shot("03-inner-reset.png");

  // ---- 循环：#3 与 #5，同一小节 m3 的两个不同遍 ----
  await page.locator('[data-testid="seq-row"][data-index="2"]').click();
  check('点击列表跳到 #3', /3 \/ 16/.test(await pos()));
  await tid('btn-mark-start').click();

  await page.locator('[data-testid="seq-row"][data-index="4"]').click();
  check('点击列表跳到 #5', /5 \/ 16/.test(await pos()));
  await tid('btn-mark-end').click();

  const rangeText = (await tid('loop-range').innerText()).replace(/\s+/g, ' ');
  check('循环区间 #3 第3小节 ↔ #5 第3小节', rangeText.includes('#3') && rangeText.includes('#5') && rangeText.includes('第3小节'), rangeText);
  await shot("04-loop-marked.png");

  // 下一页：尾 -> 首
  await tid('btn-next').click();
  check('尾后下一页回绕到 #3', /3 \/ 16/.test(await pos()), await pos());
  check('回绕计数=1', (await tid('loop-laps').innerText()).includes('1'));

  // 上一页：首 -> 尾（双向回绕）
  await tid('btn-prev').click();
  check('首前上一页反向回绕到 #5', /5 \/ 16/.test(await pos()), await pos());
  check('回绕计数=2', (await tid('loop-laps').innerText()).includes('2'));
  await shot("05-loop-wrap.png");

  // ---- 非法换谱：错误提示且原谱/位置/循环保留 ----
  await tid('btn-open-json').click();
  await page.waitForSelector('[data-testid="json-dialog"]');
  await tid('json-editor').fill('{ "body": [!!!不是合法JSON');
  await tid('json-apply').click();
  await page.waitForSelector('[data-testid="json-error"]');
  check('非法 JSON 显示错误', await tid('json-error').isVisible());
  check('错误信息提到 JSON', (await tid('json-error').innerText()).includes('JSON'));
  await shot("06-invalid-json-preserved.png");

  check('失败后原谱标题保留', (await tid('score-title').innerText()).includes('嵌套反复示例曲'));
  check('失败后位置保留 #5', /5 \/ 16/.test(await pos()), await pos());
  check('失败后循环区间保留', await tid('loop-range').isVisible());
  const rangeAfter = (await tid('loop-range').innerText()).replace(/\s+/g, ' ');
  check('失败后循环仍是 #3↔#5', rangeAfter.includes('#3') && rangeAfter.includes('#5'), rangeAfter);

  await tid('json-cancel').click();
  await page.waitForSelector('[data-testid="json-dialog"]', { state: 'detached' });

  // ---- 退出循环：位置不变，从原地按整首继续 ----
  await tid('btn-exit-loop').click();
  check('退出后 loop-range 消失', (await tid('loop-range').count()) === 0);
  check('退出后位置仍为 #5', /5 \/ 16/.test(await pos()), await pos());
  await tid('btn-next').click();
  check('退出后下一页到 #6（整首顺序，第5小节尾句）', /6 \/ 16/.test(await pos()) && (await measureNo()) === '5', `${await pos()} m${await measureNo()}`);
  await tid('btn-next').click();
  check('继续到 #7 第6小节', /7 \/ 16/.test(await pos()) && (await measureNo()) === '6');

  // ---- 合法换谱成功 ----
  await tid('btn-open-json').click();
  await page.waitForSelector('[data-testid="json-dialog"]');
  await tid('fill-example-twinkle').click();
  await tid('json-apply').click();
  await page.waitForSelector('[data-testid="json-dialog"]', { state: 'detached' });
  check('合法换谱后标题=小星星', (await tid('score-title').innerText()).includes('小星星'));
  check('新谱位置 1/9', /1 \/ 9/.test(await pos()), await pos());
  check('新谱循环已重置（无 loop-range）', (await tid('loop-range').count()) === 0);
  await shot("07-new-score.png");

  // 键盘翻页真实按键
  await page.keyboard.press('ArrowRight');
  check('真实键盘 → 到 2/9', /2 \/ 9/.test(await pos()), await pos());

  // ---- 尾句互换：写回 JSON、当前页与循环跟随、刷新后恢复 ----
  // 先切回嵌套示例（前面换成了小星星）
  await page.getByTestId('example-select').selectOption('nested');
  check('切回嵌套示例', (await tid('score-title').innerText()).includes('嵌套反复示例曲'));

  // 当前页 #4（m4 第一尾句），循环 #4(m4) ↔ #6(m5)：两个端点都在被换的尾句里
  await page.locator('[data-testid="seq-row"][data-index="3"]').click();
  await tid('btn-mark-start').click();
  await page.locator('[data-testid="seq-row"][data-index="5"]').click();
  await tid('btn-mark-end').click();
  await page.locator('[data-testid="seq-row"][data-index="3"]').click();
  check('互换前位置 #4 m4', /4 \/ 16/.test(await pos()) && (await measureNo()) === '4', `${await pos()} m${await measureNo()}`);

  // 选错：两遍都选第 1 遍 -> 提示原因、按钮禁用、状态原样保留
  await tid('btn-open-swap').click();
  await page.waitForSelector('[data-testid="swap-dialog"]');
  await tid('swap-repeat-select').selectOption({ index: 1 }); // B 句（内层）
  await tid('swap-pass-b').selectOption('1');
  check('选同一遍时提示原因', (await tid('swap-preview').innerText()).includes('请选择两个不同的遍次'));
  check('选错时确认按钮被禁用', await tid('swap-apply').isDisabled());
  await tid('swap-cancel').click();
  await page.waitForSelector('[data-testid="swap-dialog"]', { state: 'detached' });
  check('选错后位置保留 #4', /4 \/ 16/.test(await pos()), await pos());
  check('选错后循环仍是 #4 第4小节 ↔ #6 第5小节', (await tid('loop-range').innerText()).includes('#4 第4小节'));

  // 正确选择：内层反复第 1 遍 ⇄ 第 2 遍
  await tid('btn-open-swap').click();
  await page.waitForSelector('[data-testid="swap-dialog"]');
  await tid('swap-repeat-select').selectOption({ index: 1 });
  check('预览显示可以互换', (await tid('swap-preview').innerText()).includes('可以互换'));
  await shot('12-swap-dialog.png');
  await tid('swap-apply').click();
  await page.waitForSelector('[data-testid="swap-dialog"]', { state: 'detached' });
  check('互换成功提示写回 JSON', (await tid('notice').innerText()).includes('写回 JSON'));

  // 当前页跟着 m4 挪到 #6（内层第 2 遍的第一尾句）
  check('互换后当前页跟随到 #6', /6 \/ 16/.test(await pos()), await pos());
  check('互换后仍是第 4 小节', (await measureNo()) === '4');
  check('m4 现在在内层第 2 遍', (await tid('pass-badges').innerText()).includes('B 句（内层） · 第 2/2 遍'));
  // 循环两端换了先后，按新演奏次序归一化
  const swapRange = (await tid('loop-range').innerText()).replace(/\s+/g, ' ');
  check('循环跟随为 #4 第5小节 ↔ #6 第4小节',
    swapRange.includes('#4') && swapRange.includes('第5小节') && swapRange.includes('#6') && swapRange.includes('第4小节'),
    swapRange);
  await shot('13-after-swap.png');

  // 新演奏顺序：#4 变为 m5（第二尾句）；外层第 2 遍同样按新顺序（#11 m5、#13 m4）
  await page.locator('[data-testid="seq-row"][data-index="3"]').click();
  check('#4 变为 m5（第二尾句）', (await measureNo()) === '5' && (await tid('ending-badge').innerText()).includes('第二尾句'));
  await page.locator('[data-testid="seq-row"][data-index="10"]').click();
  check('外层第 2 遍里 #11 也是 m5', (await measureNo()) === '5');
  await page.locator('[data-testid="seq-row"][data-index="12"]').click();
  check('外层第 2 遍里 #13 是 m4', (await measureNo()) === '4');

  // 改动已写回 JSON 原文
  await tid('btn-open-json').click();
  await page.waitForSelector('[data-testid="json-dialog"]');
  const swappedDoc = await tid('json-editor').evaluate((el) => JSON.parse(el.value));
  const innerEndings = swappedDoc.body[1].body[1].endings;
  check('JSON 写回：第一尾句改到第 2 遍', JSON.stringify(innerEndings[0].passes) === '[2]', JSON.stringify(innerEndings.map((e) => e.passes)));
  check('JSON 写回：第二尾句改到第 1 遍', JSON.stringify(innerEndings[1].passes) === '[1]');
  await tid('json-cancel').click();
  await page.waitForSelector('[data-testid="json-dialog"]', { state: 'detached' });

  // 停在 #6（m4）后刷新：恢复互换后的谱、当前页与循环
  await page.locator('[data-testid="seq-row"][data-index="5"]').click();
  check('刷新前停在 #6 m4', /6 \/ 16/.test(await pos()) && (await measureNo()) === '4');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid="stage"]');
  check('刷新后恢复当前页 #6 m4', /6 \/ 16/.test(await pos()) && (await measureNo()) === '4', `${await pos()} m${await measureNo()}`);
  const reloadRange = (await tid('loop-range').innerText()).replace(/\s+/g, ' ');
  check('刷新后循环恢复为 #4 第5小节 ↔ #6 第4小节',
    reloadRange.includes('#4') && reloadRange.includes('第5小节') && reloadRange.includes('#6') && reloadRange.includes('第4小节'),
    reloadRange);
  await shot('14-after-reload.png');
  await page.locator('[data-testid="seq-row"][data-index="3"]').click();
  check('刷新后新顺序仍生效（#4 = m5）', (await measureNo()) === '5');
} catch (err) {
  check('浏览器流程未抛出异常', false, err?.stack?.split('\n').slice(0, 3).join(' | ') || String(err));
  await page.screenshot({ path: `${SHOT_DIR}error.png` }).catch(() => {});
} finally {
  await browser.close();
}

const failed = steps.filter((s) => !s.ok);
console.log(`\n总计 ${steps.length} 项检查，失败 ${failed.length} 项。截图目录：selfcheck-screenshots/`);
process.exit(failed.length ? 1 : 0);
