/** 将当前 SVG 控件与平台图标导出为离线预览和压缩包。 */
import { paths, shapes, iconWeight } from '../src/ui/iconPaths.ts'
import {
  readFileSync,
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  renameSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'

// 导出物随时可从图标源码重建，不覆盖手工设计稿或写入版本库。
const output = resolve('dist/icons')
mkdirSync(output, { recursive: true })
const target = join(output, 'FunOnline-Icons.zip')
const work = mkdtempSync(join(output, '.tmp-'))
try {
  const files = []
  const examples = {}
  for (const [name, shape] of Object.entries(shapes)) {
    for (const active of shape.active ? [false, true] : [false]) {
      const id = name + (active ? '-active' : '')
      const { ink, line } = paths(name, active)
      const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="96" height="96">' +
        (ink
          ? '<path fill="#AC3917" fill-rule="evenodd" d="' + ink + '"/>'
          : '') +
        (line
          ? '<path fill="none" stroke="#AC3917" stroke-width="' + iconWeight(name) + '" stroke-linecap="round" stroke-linejoin="round" d="' +
            line +
            '"/>'
          : '') +
        '</svg>'
      files.push(id + '.svg')
      writeFileSync(join(work, id + '.svg'), svg)
      examples[id] = svg.replaceAll('#AC3917', 'currentColor')
    }
  }
  execFileSync('zip', ['-q', '-X', 'icons.zip', ...files], { cwd: work })
  renameSync(join(work, 'icons.zip'), target)
  const png = (name) =>
    'data:image/png;base64,' +
    readFileSync('assets/' + name + '.png').toString('base64')
  const tabs = ['Landscape', 'Journal', 'MusicNotes', 'Profile']
  const row = (selected) =>
    tabs
      .map(
        (id, i) =>
          `<div class="${selected ? 'on' : ''}">${examples[id + (selected ? '-active' : '')]}<small>${['画报', '阅读', '乐库', '我的'][i]}</small></div>`,
      )
      .join('')
  const groups = [
    ['导航与收藏', [...tabs, 'Heart'].flatMap((x) => [x, x + '-active'])],
    [
      '播放与队列',
      'Play Pause SkipBack SkipForward Queue Wave Repeat RepeatOne Shuffle RecordDisc RecordDisc-active PlayCircle'.split(
        ' ',
      ),
    ],
    [
      '壁纸与浏览',
      'Search Download ZoomIn ZoomOut Fit Maximize List Filter HistoryArrow Clock'.split(
        ' ',
      ),
    ],
    [
      '方向与操作',
      'ChevronLeft ChevronRight ChevronDown ArrowRight Open OpenCircle Close Check'.split(
        ' ',
      ),
    ],
    [
      '存储与状态',
      'Storage StorageWarning Trash Feedback Privacy Retry Offline'.split(' '),
    ],
  ]
  const ids = groups.flatMap(([, items]) => items)
  if (new Set(ids).size !== files.length || ids.some((id) => !examples[id]))
    throw Error('控件分组与导出资源不一致')
  writeFileSync(
    join(output, 'Icons.html'),
    `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>随身画报 · 应用图标与控件</title><style>
  body{margin:0 auto;max-width:840px;padding:5vw;background:#fcfaf5;color:#201f1b;font:15px system-ui}header,.marks,nav,section{display:flex;align-items:center}header{gap:24px;flex-wrap:wrap}h1{font:700 30px "Songti SC",serif;margin:0}p{line-height:1.7;color:#52615a;margin:8px 0}h2{font-size:17px;margin:36px 0 12px}img{border-radius:22%}.marks{gap:12px}i{width:48px;height:48px;border-radius:50%;overflow:hidden}i img{width:150%;margin:-25%}nav,section{justify-content:space-around;padding:14px 0;border-top:1px solid #d9ddd6}nav div{color:#65605a;display:grid;justify-items:center;gap:4px}.on{color:#ac3917;font-weight:700}svg{width:24px;height:24px}section{background:#14171b;color:white}section b{background:#ff9965;color:#14171b;display:grid;place-items:center;width:52px;height:52px;border-radius:50%}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr))}figure{margin:0;text-align:center;border-top:1px solid #d9ddd6;padding:20px 0;color:#ac3917}figcaption{color:#52615a;margin-top:10px;font:12px monospace}figure[data-name=Heart-active]{color:#c32f48}
  </style><header><div class="marks"><img alt="随身画报" width="108" src="${png('icon')}"><img alt="小尺寸" width="40" src="${png('icon')}"><i><img alt="Android 圆形蒙版模拟" src="${png('adaptive-icon')}"></i></div><div><h1>随身画报</h1><p>陶橙 #AC3917　纸白 #FCFAF5　杏橙 #FF9965</p></div></header>
  <h2>底栏 · 常规与选中</h2><nav>${row(false)}</nav><nav>${row(true)}</nav>
  <h2>播放控制</h2><section>${examples.SkipBack}<b>${examples.Play}</b>${examples.SkipForward}${examples.Queue}</section>
  ${groups.map(([label, items]) => '<h2>' + label + '</h2><main>' + items.map((id) => '<figure data-name="' + id + '">' + examples[id] + '<figcaption>' + id + '</figcaption></figure>').join('') + '</main>').join('')}</html>`,
  )
  console.log(files.length, 'SVGs')
} finally {
  rmSync(work, { recursive: true, force: true })
}
