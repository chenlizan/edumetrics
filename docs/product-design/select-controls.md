# 全局 select 箭头与对齐

日期：2026-10-10。状态：用户已确认修正全系统 select 箭头；已实施、已完成桌面浏览器视觉验收和项目端到端测试。

## 目标与范围

根据[用户截图](references/select-arrow-before.png)，排查并统一四角色、原型／真实模式中所有原生单选 select 的箭头形状、垂直位置和右侧留白。覆盖筛选栏、图表标题、业务表单、弹窗、禁用控件与 30px 紧凑控件。原型共享 Select 当前为原生 select 叠加 Lucide 图标，真实业务页直接使用浏览器箭头；统一为同一 SVG 背景，保留原生 select。

## 角色权限、数据与指标口径

纯视觉修正，四角色与访客共用；不修改选项、默认值、筛选与计分规则、角色权限或 API 数据。已有各页面文档仍是业务规则来源。

## 交互与生命周期

使用左右对称、两侧等长的向下折线；SVG 画布及折线中心重合，背景按控件高度 50% 居中，右侧间距 12px、图标 14px、右内边距至少 36px，预留文字与箭头间距。各页面保留原高度、宽度、底色、圆角和布局。点击箭头区域仍操作原生 select，Tab、方向键、Enter 和 onChange 保持原生行为；保留焦点指示和禁用状态。多选及 size > 1 的列表控件不绘制下拉箭头。强制颜色模式保留系统原生箭头。

## 接口、错误处理与历史兼容

SVG 由项目静态服务提供，不新增 API；资源加载错误列为验收失败。默认／真实模式及懒加载样式共用全局规则，避免页面 background、padding 简写覆盖箭头。共享 Select 删除重复叠加图标；现有标签、表单字段和 DOM 选择器保持兼容。

## 非目标与假设

不替换原生选项弹出菜单，不调整非 select 的账号菜单、页面折叠图标或异步 Picker。不扩展移动端支持。14px 图标和 12px 右边距为本次实施选择，用户未指定像素值。

## 验收标准

- 所有单选 select 使用同一箭头，折线无倾斜、不重叠、垂直居中。
- 1366 × 900、1672 × 941 桌面尺寸覆盖波次、指标、设置／学校列表、采集、原型筛选与表单。
- 不同高度、长选项及禁用状态下文字和箭头不相碰；禁用项仍不能操作。
- 实际执行筛选选择、查询、重置及弹窗中的选择，状态正确更新。
- 页面身份正确、内容非空、无框架错误覆盖层、无相关控制台异常；构建和现有 E2E 通过。

## 实施状态、实际验证与剩余问题

已实施：`public/assets/ui/select-chevron.svg` 定义统一对称折线，`src/select.css` 为所有原生单行 select 提供箭头背景与留白，`src/main.tsx` 全局加载。共享 Select 删除叠加 SVG，移除其 `outline: none` 以恢复全局键盘焦点样式。页面的 background／padding 简写只可覆盖底色和其他内边距，统一箭头属性及右内边距使用局部 `!important` 保护，避免懒加载页面重新覆盖；没有调整页面级业务组件。

Browser 插件不可用，使用现有 Playwright + Google Chrome，复用本项目 `http://localhost:5173` 服务，独立上下文隔离四角色账号。专项使用有效数据库验证码挑战并替换验证码图片；登录和业务接口为真实 API。匿名 `/auth/me` 的预期 401 在专项中归一为未登录身份，项目原 E2E 保留匿名接口验证。

2026-10-10 实际执行结果：

| 检查 | 结果 |
| --- | --- |
| 页面身份、非空内容、框架错误覆盖层 | 四角色菜单中全部原型／真实模式页面逐页检查通过。 |
| 箭头样式与重复图标 | 在 1366 × 900、1672 × 941 下，单选 select 均使用统一资源、14px 尺寸、右侧 12px／垂直 50% 定位、36px 右内边距；无叠加 SVG。 |
| 弹窗、紧凑控件与禁用状态 | 波次创建、指标创建、账号创建弹窗检查通过；学校列表 30px 控件在两种桌面尺寸下对齐，学校类型仍为禁用状态。 |
| 交互 | 波次类型选择 → 查询向 API 发送对应 kind → 重置恢复全部类型；点击箭头区域能聚焦 select，Tab 可离开，焦点边框可见；波次／指标弹窗选项可更新。未提交新业务记录。 |
| 强制颜色模式 | 模拟 forced-colors 时切回系统原生箭头，背景图不干扰系统颜色。 |
| 控制台 | 全部巡检流程无相关页面异常、控制台错误或警告。 |
| 构建 | `npm run build` 通过。 |
| 完整 E2E | `E2E_URL=http://localhost:5173 npm run test:e2e` 全部通过，覆盖真实登录、导入／账号、业务流程、动态指标与采集并发等原有回归。 |

专项共 136 条页面／交互／控制台记录，含跨模式和视口重复渲染的控件；完整记录：[before-verification.json](evidence/select-controls/before-verification.json)、[after-verification.json](evidence/select-controls/after-verification.json)。原项目 E2E 按既有行为在本地开发库创建 E2E 测试记录。

参考对比：截图中的浏览器默认箭头已替换为等长对称折线，原型与真实业务页共用同一规则；各页面控件的既有高度和底色保留。

验收证据：[波次筛选修正后局部图](evidence/select-controls/after-wave-filter-detail.png)、[学校紧凑筛选 1366](evidence/select-controls/after-school-filter-detail-1366.png)、[学校紧凑筛选 1672](evidence/select-controls/after-school-filter-detail-1672.png)、[波次表单](evidence/select-controls/after-wave-dialog-1672.png)、[指标表单](evidence/select-controls/after-indicator-dialog-1672.png)、[账号表单](evidence/select-controls/after-account-dialog-1672.png)、[学生学业筛选](evidence/select-controls/after-student-academic-1366.png)。人工查看波次筛选、学校紧凑筛选、波次／指标表单截图，箭头对称、居中、无文字重叠。

剩余问题：本次视觉修正无已知阻塞。未验证移动端、Safari／Firefox、线上部署及原生选项浮层内的方向键／Enter 选择；键盘焦点和 Tab 导航已验证。原生 select 选项菜单及键盘事件处理保持原实现。
