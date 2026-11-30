// 首例模板：交通实验《给城市加一条路，谁会更早到家？》
// 这是创作器里"从首例模板开始"的初始草稿；作者署名、预览、运行基线后才成为发行版本。
// 短摘已对照原文核对：教材图 8.1/8.2 图注（书页 230、232），Braess 英译本摘要。
import { RUNNER } from './expr.js';

export function braessTemplate() {
  return {
    title: '给城市加一条路，谁会更早到家？',
    question: '如果你能免费修这条路，大家会更快到家吗？',
    intro: '每天早上有 4,000 辆车从 A（住宅区）开往 B（市中心）。有两条路线：经过 C 的上线，或经过 D 的下线。现在可以在 C 和 D 之间开放一条不花时间的捷径。',
    view: 'braess-network',
    sources: [
      {
        id: 'S1', kind: 'original-research',
        title: 'On a Paradox of Traffic Planning（德文原文 Über ein Paradoxon aus der Verkehrsplanung 的英译本）',
        authors: 'Dietrich Braess；Anna Nagurney、Tina Wakolbinger 英译',
        year: '1968（德文原文）／2005（英译）',
        url: 'https://doi.org/10.1287/trsc.1050.0127',
        locator: '英译本摘要；Transportation Science 39(4)，第 446–450 页',
        excerpt: 'may cause a redistribution of the traffic that results in longer individual running times',
        excerptNote: '只携带摘要中的一句短摘；全文版权归出版方，请经链接查阅。',
      },
      {
        id: 'S2', kind: 'worked-example',
        title: 'Networks, Crowds, and Markets: Reasoning about a Highly Connected World，第 8 章 Modeling Network Traffic using Game Theory',
        authors: 'David Easley、Jon Kleinberg',
        year: '2010',
        url: 'https://www.cs.cornell.edu/home/kleinber/networks-book/networks-book-ch08.pdf',
        locator: '§8.1–8.2；图 8.1（书页 230）、图 8.2（书页 232）',
        excerpt: 'the travel time at equilibrium is now 80 minutes',
        excerptNote: '短摘出自图 8.2 图注（书页 232）；未开捷径时的 65 分钟见图 8.1 图注（书页 230）。只携带必要短摘，全文见作者公开的预印本链接。',
      },
      {
        id: 'S3', kind: 'teaching-variant',
        title: '本作品的教学变体：4,000 辆以外的车流量',
        authors: '作品作者（依 S2 的路网与选路假设重算）',
        year: '',
        url: '',
        locator: '不是教材原文；每个数值都可在本作品内重算',
        excerpt: '',
        excerptNote: '教材只算了 4,000 辆这一例。其余车流量下的耗时由本作品按同一模型重算，责任在作品作者。',
      },
    ],
    assumptions: [
      { id: 'A1', text: '路网：从 A 到 B 有两条路线 A→C→B 和 A→D→B。A→C 与 D→B 是会堵的路段，有 x 辆车时耗时 x/100 分钟；C→B 与 A→D 不受车流影响，固定 45 分钟。' },
      { id: 'A2', text: '捷径：开放后新增单向路段 C→D，耗时 0 分钟，与车流无关。' },
      { id: 'A3', text: '选路：每位司机只为自己挑耗时最短的路线；比较的是没有人能靠单方面改道变快时（均衡）的耗时。' },
      { id: 'A4', text: '定义域：总车流 N 只取 100、200、…、4000 辆。在这个范围内，会堵的路段即使承担全部车流也至多 40 分钟，少于固定路段的 45 分钟，所以捷径开放后所有人都走 A→C→D→B。' },
    ],
    parameters: [
      { name: 'N', label: '总车流', unit: '辆', kind: 'integer', min: 100, max: 4000, step: 100, baseline: 4000, assumptionIds: ['A4'], note: '早高峰从 A 开往 B 的车辆总数。' },
    ],
    outputs: [
      { name: 'x旧', label: '未开捷径：每条会堵路段的车流', unit: '辆', expr: 'N/2', assumptionIds: ['A1', 'A3'], note: '两条路线对称，均衡时各走一半。', primary: false },
      { name: 'c旧', label: '未开捷径：会堵路段耗时', unit: '分', expr: 'x旧/100', assumptionIds: ['A1'], note: '', primary: false },
      { name: 'T旧', label: '未开捷径：每人通行时间', unit: '分', expr: 'c旧 + 45', assumptionIds: ['A1', 'A3'], note: '一段会堵路段加一段固定路段，等价于 45 + N/200。', primary: true },
      { name: 'x新', label: '开放捷径：每条会堵路段的车流', unit: '辆', expr: 'N', assumptionIds: ['A2', 'A3', 'A4'], note: '所有车都走 A→C→D→B，两段会堵路段各承担全部车流。', primary: false },
      { name: 'c新', label: '开放捷径：会堵路段耗时', unit: '分', expr: 'x新/100', assumptionIds: ['A1'], note: '', primary: false },
      { name: 'T新', label: '开放捷径：每人通行时间', unit: '分', expr: 'c新 + 0 + c新', assumptionIds: ['A1', 'A2', 'A3', 'A4'], note: '两段会堵路段加耗时为 0 的捷径，等价于 2N/100。', primary: true },
      { name: 'Δ', label: '加路后的变化（新 − 旧）', unit: '分', expr: 'T新 - T旧', assumptionIds: [], note: '正值代表更慢。等价于 3N/200 − 45。', primary: true },
      { name: 'T退', label: '开放捷径后，单独一人退回旧路线的耗时', unit: '分', expr: 'c新 + 45', assumptionIds: ['A1', 'A3'], note: '均衡检查：它不小于 T新，所以没有人愿意单方面改道。', primary: false },
    ],
    comparison: { output: 'Δ', positive: '加路后更慢', negative: '加路后更快', zero: '恰好持平' },
    claims: [
      {
        id: 'C1', quantifier: 'exists', predicate: 'Δ > 0', provenance: 'source',
        text: '在司机各自选最快路线的路网里，扩建路网有时反而让每个人的通行时间变长。',
        scope: '原论文说的是一般路网，并用另一组数值举例。本作品只在教材的四节点路网、N 取 100…4000 的范围内检验“存在这样的情形”。',
        author: 'Dietrich Braess', sourceId: 'S1',
        quote: 'may cause a redistribution of the traffic that results in longer individual running times',
        locator: '英译本摘要',
        at: null, expected: null, expectedText: null,
      },
      {
        id: 'C2', quantifier: 'instance', predicate: 'Δ > 0', provenance: 'source',
        text: '教材算例：4,000 辆车时，开放捷径后每人的均衡通行时间从 65 分钟变成 80 分钟。',
        scope: '只说这一例：N = 4000。',
        author: 'David Easley、Jon Kleinberg', sourceId: 'S2',
        quote: 'the travel time at equilibrium is now 80 minutes',
        locator: '图 8.2 图注，书页 232；65 分钟见图 8.1 图注，书页 230',
        at: { N: 4000 }, expectedText: { T旧: '65', T新: '80' }, expected: { T旧: 65, T新: 80 },
      },
    ],
    baseline: { evidenceType: 'model-derivation', expectedText: { T旧: '65', T新: '80', Δ: '15' }, expected: { T旧: 65, T新: 80, Δ: 15 } },
    checkpoints: [
      { id: 'K1', label: '分界上方相邻点', sourceId: 'S3', inputs: { N: 3100 }, expectedText: { T旧: '60.5', T新: '62', Δ: '1.5' } },
      { id: 'K2', label: '持平', sourceId: 'S3', inputs: { N: 3000 }, expectedText: { T旧: '60', T新: '60', Δ: '0' } },
      { id: 'K3', label: '分界下方相邻点', sourceId: 'S3', inputs: { N: 2900 }, expectedText: { T旧: '59.5', T新: '58', Δ: '-1.5' } },
      { id: 'K4', label: '加路更快', sourceId: 'S3', inputs: { N: 2000 }, expectedText: { T旧: '55', T新: '40', Δ: '-15' } },
    ],
    tolerance: { abs: '1e-9' },
    challenge: {
      prompt: '你能找到一个车流量，让这条捷径真的帮到大家吗？',
      guessPrompt: '先猜一猜：捷径开放以后，这 4,000 辆车里的每个人……',
      guessOptions: [
        { label: '会更早到家', when: 'Δ < 0' },
        { label: '没什么变化', when: 'Δ == 0' },
        { label: '反而更晚到家', when: 'Δ > 0' },
      ],
    },
    derivation: [
      '1. 未开捷径：两条路线对称，均衡时各走 N/2 辆，每人耗时 T旧 = (N/2)/100 + 45 = 45 + N/200。',
      '2. 开放捷径：只要 N ≤ 4000，会堵路段即使承担全部车流也只要 N/100 ≤ 40 分钟，比固定路段的 45 分钟短。所以不管别人怎么走，先走 A→C、经捷径到 D、再走 D→B 对自己总是更快：所有人都走 A→C→D→B，T新 = N/100 + 0 + N/100 = 2N/100。',
      '3. 差值 Δ = T新 − T旧 = 3N/200 − 45。解 Δ = 0 得 N = 3000：N < 3000 时加路更快，N = 3000 时持平，N > 3000 时加路更慢。',
    ].join('\n'),
    license: '存在性结论归 Dietrich Braess；路网与 4,000 辆车算例出自 Easley 与 Kleinberg 教材第 8 章（作者公开的预印本）。本作品只携带必要短摘和定位，不再分发原文。作品自身的文字、参数与算式允许署名改编：改编时请保留来源与各代署名。',
    runner: { ...RUNNER },
  };
}
