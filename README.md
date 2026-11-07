# EduMetrics 学生核心素养发展监测平台

EduMetrics 使用 React 19 + TypeScript 前端、FastAPI + SQLAlchemy 2 后端和 MySQL 8。平台提供教育局、学校、教师和学生四类角色。默认入口与 `?mode=live` 入口中已完成接入的页面共用真实数据库，授权范围由服务端的区域、学校、班级或学生归属决定；尚未迁移的原型页以对应设计状态为准。系统设置、波次管理、指标体系、指标测评结果、教育局首页驾驶舱、学生成长档案、分析评价、干预反馈、数据治理及数据采集／填报在两种模式下共用真实 API，提供四角色账号管理、学校查询／导入和已完成操作审计；其他真实业务能力包括档案与监测历史、数据采集审核、成长任务、干预、师生消息、导入与基础统计。学校总览、班级监测、学校学生档案、学校分析评价与学校干预反馈也在两种模式共用真实 API。教师七个主页面也已统一为真实 API；学生六个主页面已统一真实接口，包含成长档案、综合素养与仅本人可见的自主成长／活动记录。

首版仅支持桌面端，建议浏览器窗口宽度不低于 1280px；移动端布局与验收不在本期开发范围。

产品目标、页面清单和统一约定见 [产品设计目录](docs/product-design/README.md)。各页面设计同时记录实施状态、验收结果及剩余问题。
完整页面设计：[系统设置与学校列表](docs/product-design/system-settings.md)、[波次管理](docs/product-design/wave-management.md)、[指标体系与动态测评](docs/product-design/indicator-system.md)、[数据采集与多校填报](docs/product-design/data-collection.md)、[产品图标统一](docs/product-design/product-brand.md)、[教育局学生成长档案](docs/product-design/student-archives.md)、[教育局分析评价](docs/product-design/analysis-evaluation.md)、[教育局干预反馈](docs/product-design/intervention-feedback.md)、[教育局数据治理](docs/product-design/data-governance.md)、[教育局首页驾驶舱](docs/product-design/bureau-dashboard.md)。设计讨论、确认与实现变更均须主动保存，维护约定见 [AGENTS.md](AGENTS.md)。

**终端范围（长期约定）**：本项目仅面向桌面端，今后的设计、开发和验收均不考虑手机模式；常规验收1672×941、1366×900。仅用户明确变更要求时重新考虑手机适配，详见[AGENTS.md](AGENTS.md)。

## 本地启动

```sh
docker compose up -d --build
```

Compose 会同时启动 MySQL、API 和前端开发服务器。前端源码挂载到容器内，修改后由 Vite 热更新；前端容器固定映射到 `5173`，API 仍映射到 `8000`。如果只需在宿主机运行前端，可改用 `npm ci && npm run dev -- --port 5173 --strictPort`，此时 Vite 会将 `/api` 代理到宿主机的 `8000`。

**Docker Hub 国内镜像加速**

本机 Docker Desktop 在 **Settings → Docker Engine** 的现有 JSON 中配置以下字段，保存后使用 **Apply & restart** 生效；该配置影响本机所有项目，不随仓库自动分发。macOS 对应配置文件为 `~/.docker/daemon.json`，修改前应备份并保留其他已有字段。

```json
"registry-mirrors": [
  "https://docker.1ms.run",
  "https://docker.m.daocloud.io",
  "https://docker.xuanyuan.me"
]
```

以上为现有 JSON 中的字段片段，需注意与其他字段之间的逗号。配置后用 `docker info --format '{{json .RegistryConfig.Mirrors}}'` 检查生效地址，使用 `docker pull hello-world:latest` 验证默认 Docker Hub 拉取。2026-10-21 实测：三个地址均通过显式镜像地址的 `hello-world:latest` 拉取；本机重启后已显示全部三个加速地址，默认 `docker pull hello-world:latest` 也成功。公共第三方服务的可用性及镜像覆盖范围可能变化。项目的 `mysql:8.4` 和后端 Dockerfile 镜像名称保持原写法。

前端开发、调试、联调、浏览器验收和端到端测试只能使用 **5173** 端口。启动时使用 `--strictPort`，禁止端口占用后自动切换到其他端口；若 5173 已被本项目服务占用，复用该服务，否则先排查并解决占用后再启动。需要隔离测试状态时使用独立浏览器上下文，不通过更换端口隔离。

默认入口在 [http://localhost:5173/#login](http://localhost:5173/#login)，真实业务界面在 [http://localhost:5173/?mode=live#login](http://localhost:5173/?mode=live#login)，API 文档在 [http://localhost:8000/docs](http://localhost:8000/docs)。除系统设置、波次管理、指标体系、指标测评结果、教育局学生成长档案、分析评价、干预反馈、数据治理、教育局驾驶舱、学校总览／班级监测／学生档案／分析评价／干预反馈、教师工作台／班级管理／档案／分析／干预／沟通／任务、学生首页／成长档案／学业表现／综合素养／成长任务／互动反馈及数据采集／填报外，原型界面的统计、记录与操作使用浏览器本地演示数据，不代表数据库中的业务数据。系统设置中的账号、学校和审计，以及波次管理的列表、日程、进度和版本记录，以及指标配置、发布快照与动态测评结果始终来自数据库。前端容器中的 Vite 将 `/api` 代理到 Compose 的 `api:8000`，宿主机启动时默认代理到 `127.0.0.1:8000`；后端 API 对外端口保持 8000。`compose.yaml` 中的数据库凭据仅供本地开发，不可用于正式部署。

新建空数据库时，可以先写入虚构演示数据：

```sh
docker compose exec -e DEMO_SEED=true api python -m app.seed_demo
```

该命令只允许空用户库，不能覆盖已有数据。四个演示账号为 `bureau_demo`、`school_demo`、`teacher_demo`、`student_demo`，密码均为 `DemoPass123!`。开发模式的登录页默认填入 `bureau_demo` 和演示密码；正式构建不预填。正式环境不执行种子命令；先通过 `python -m app.bootstrap --region-id <区域编码> --region-name <区域名称> --account <管理员账号> --name <姓名>` 创建第一个管理员，密码在终端交互输入。

## 系统设置 · 学校分类

教育局／学校管理员在“系统设置 → 学校管理”可切换学校列表、行政区划、学校类型和学段管理。分类选中状态保存在地址的 `section=regions|types|stages` 参数，刷新及前进／后退可恢复；旧 `?tab=schools` 仍默认学校列表。行政区划、学校类型及学段展示完整授权范围的真实学校／学生数，可点“查看学校”进入对应筛选；学校列表和详情同步显示类型。类型采用公办／民办／其他，历史未填写学校单列“未录入”。类型由教育局通过学校导入维护，学校管理员只读本校。

学校模板表头为 `school_code,name,stage,school_type`，CSV／XLSX 均支持。旧三列模板、类型缺列或留空保留已有类型，新学校留空为未录入；填写“未录入”明确清空原类型。非法类型、错误列名或多余数据列在预览报错，不能提交；重复提交同一批次不会重复写入。

`GET /api/v1/settings/school-catalog` 仅教育局／学校管理员可用，返回行政区、类型和学段统计；`GET /schools` 支持组合 `schoolType=公办|民办|其他|未录入`，以及 `stageMatch=exact` 的学段分类联动，原有学段包含筛选保持兼容。本轮新增迁移 `v17eacb6532f`（可空学校类型、合法值约束及区域＋类型索引），更新时运行 `docker compose up -d --build api`，容器启动会自动迁移，保留既有学校及历史关联；前端继续复用 5173、API8000。专项命令 `E2E_URL=http://localhost:5173 node qa/school-types.mjs` 及 `node qa/settings-school-tabs.mjs` 已纳入 `npm run test:e2e`。规则与实际结果见[系统设置设计](docs/product-design/system-settings.md)。

## 核心流程

- 教育局或学校管理员发布面向学校的填报任务；教师提交所负责班级记录，学校审核或退回，全部通过后汇总提交。
- 教师发布班级成长任务；学生开始、提交，教师审核或退回。任务状态不会修改监测分数。
- 教师制定干预方案并跟踪、提交复核；学校退回、通过并结案。每次操作留存事件和审计记录。
- 学生与负责教师在同一会话中往返消息；家长角色尚未开放。
- 教育局按学校、班级、学生、测评结果的顺序导入 CSV/XLSX。测评导入前先在波次管理中创建并发布波次；预览返回行级错误，确认后整批提交。重复提交同一批次不会重复写入。

列表通过服务端分页，学生 CSV 导出重新应用当前用户的权限与筛选条件。测评按学生和波次保存，六维及学科缺失值保持 `null`。

## API 与数据

主要接口位于 `/api/v1`：

| 模块 | 接口 |
|---|---|
| 认证 | `GET /auth/captcha`、`POST /auth/login`、`GET /auth/me`、`POST /auth/logout` |
| 范围与档案 | `/schools`、`/classes`、`/students`、`/students/{id}/assessments`、`/summary` |
| 教育局干预反馈 | `/intervention`、`/intervention/options`、`/intervention/targets/{kind}/{id}`、详情下`/transition`和`/evaluations`、`/intervention/examples`、`/intervention/export.csv`、`/intervention/export.html` |
| 业务 | `/tasks`、`/tasks/{id}/transition`、`/submissions`、`/cases`、`/cases/{id}/transition`、`/threads/{id}/messages` |
| 管理 | `/users`（列表／创建）、`PATCH /users/{id}`、`POST /users/{id}/status`、`/users/{id}/reset-password`、`/settings/summary`、`/audit-logs`、`/imports/template/{kind}`、`/imports/preview`、`/imports/commit`、`/exports/students.csv` |
| 指标与结果 | `/indicators`、`/indicator-themes`、`/indicator-dimensions`、`/indicator-tools`（列表／详情／创建／编辑／状态）、`/indicators/summary`、`/indicators/owners`、`/indicators/export.csv`、`/indicator-versions`（列表／详情／发布）、`/indicator-versions/preview`、`/indicator-results/waves`、`/waves/{id}/indicator-version`、`/waves/{id}/indicator-results` |
| 数据采集 | `GET/POST /collection-tasks`、`GET/PATCH /collection-tasks/{id}`、`/collection-tasks/summary`、`/collection-tasks/export`；详情下 `/publish-preview`、`/publish`、`/close`、`/progress`、`/classes`、`/events`；`/collection-options/waves`、`/collection-options/schools`；`/imports/batches`、`/imports/batches/{id}/issues` |
| 波次 | `GET/POST /waves`、`GET/PATCH /waves/{id}`、`/waves/summary`、`/waves/schedule`、`/waves/{id}/preview`、`/publish`、`/copy`、`/close`、`/configure`、`/schools`、`/events`（后七项以波次详情路径为前缀） |

状态流转要求 `expectedVersion`，过期版本返回 409。登录使用 Argon2 密码哈希、服务端验证码、失败次数限制、HttpOnly 会话 Cookie 和写请求 CSRF 令牌。页面角色菜单不授予权限，服务端对列表、详情、修改和导出分别检查范围。

数据库模型、API、迁移和开发种子位于 `backend/`。迁移由 API 容器启动时执行；手动执行可运行 `docker compose exec api alembic upgrade head`。账号编辑及启停要求 `expectedVersion`；停用及重置密码撤销已有会话。账号、角色、学校和学生身份创建后固定，教师可调整负责班级。教育局管理本区域四角色账号，学校仅管理本校教师及学生；账号停用不能操作自身或区域最后一个启用的教育局管理员。系统设置默认打开账号管理，旧 `#bureau/accounts`／`#school/accounts` 地址兼容跳转到设置页。审计仅显示本区域／本校操作人产生的已提交记录，未记录的失败请求不会伪造为日志。

原型服务 `src/services/platform.ts`、`api.ts` 和 `mockStore.ts` 支持默认演示界面；`src/services/live.ts` 为 `?mode=live` 界面接入真实 API。正式部署时应使用真实业务模式，避免将演示样本当作正式数据。

## 教育局首页驾驶舱

入口：[首页驾驶舱](http://localhost:5173/#bureau/dashboard)，`?mode=live#bureau/dashboard` 共用真实API。按教育局图稿提供五筛选、五卡、同版本趋势、学校对比、维度雷达、年级热力、关注学校／班级、业务动态和逾期提醒。所有学生统计使用当前名册，0分有效、缺测不补零；均分样本不足5人隐藏。完成率不等于波次冻结目标进度；风险是名册标记，不是自动预测。无片区数据／市级基准／正式公告时明确缺项。

新增只读教育局接口 `/api/v1/bureau-dashboard`：

- `GET /api/v1/bureau-dashboard/options`、`GET /api/v1/bureau-dashboard`，查询参数 `stage`、`grade`、`schoolId`、`waveId`、`theme`、`q`。
- `GET /activity?category=...&page=1&size=4`、`/activity/{kind}/{id}`：本区已发布采集、分析报告、干预、波次事件。
- `GET /reminders?page=1&size=4`、`/reminders/{kind}/{id}`：当前逾期且未结束事项；已解除详情404。
- `GET /export.html`、`/export.csv`：当前筛选快照和学校明细，服务端鉴权、内容转义、写入导出审计。

学校、波次及详情跨区404，其他角色403。只读无新增表，现有迁移保持不变。专项 `E2E_URL=http://localhost:5173 node qa/bureau-dashboard.mjs` 已加入完整 `npm run test:e2e`；使用独立浏览器上下文和专属测试区域，结束清理本次记录。设计口径和验收证据见[页面文档](docs/product-design/bureau-dashboard.md)。

## 教育局数据治理

入口：[数据治理中心](http://localhost:5173/#bureau/governance)，`?mode=live#bureau/governance` 同样使用真实 API。按照教育局图稿实施四筛选、五卡、元数据／质量问题双表、质量快照与趋势、内部ID映射、口径规则和版本日志。点击「开始检查」后才生成检查记录，首次无历史时不显示虚构比例。

API前缀 `/api/v1/governance`，仅教育局本区域可用：

- GET `/options`、`/overview`、`/metadata`、`/rules`、`/issues`、`/issues/{id}`、`/mappings`、`/events`、`/events/{id}`；概览和问题支持`domain`、`waveId`、`issueType`、`status`、`severity`、`q`。
- POST `/scans`、`/rules`需`expectedRevision`；POST `/rules/{id}/status`、`/issues/{id}/actions`需`expectedVersion`和说明。服务端验证规则字段、范围及源数据，版本过期返回409。
- POST `/repairs/preview`支持当前筛选、`issueIds`及`fields`交集；POST `/repairs/{id}/commit`确认整批修复，仅预览创建账号可提交。最多200项、15分钟有效，源值／问题版本／治理版本变化时整批拒绝；重复提交幂等。
- GET `/export.csv`导出当前筛选或`selected`逗号分隔的问题ID；GET `/export.html`导出当前范围质量报告。均重新鉴权并转义，超过10000项须缩小范围。

检查针对已入库数据，导入文件错误仍在原导入校验入口；合法null与0分分别处理，不自动补零或修改分数。自动修复仅限允许的非关键文本首尾空格，不改学号／编码、归属或指标版本。ID映射仅指系统内部编码解析；波次不把当前名册变成历史名册。规则停用不自动解决问题，已解决后复发会重开。

新增迁移`k76ab0437085`（前置`j659af326f74`）：区域治理版本、规则、检查快照、问题、事件及修复预览。运行`docker compose up -d --build api`自动迁移；前端5173，后端8000。

专项：`docker compose exec -T api pytest -q tests/test_governance.py`和`E2E_URL=http://localhost:5173 node qa/data-governance.mjs`，后者已纳入完整`npm run test:e2e`。浏览器专项创建独立测试区域／账号，真实扫描、修复、并发校验后清理本脚本全部夹具，保留项目内证据。源图比较脚本`qa/governance-comparison.py`使用Pillow。完整规则、差异与验收见[页面设计](docs/product-design/data-governance.md)。

## 教育局干预反馈

入口：[区域干预反馈闭环管理](http://localhost:5173/#bureau/intervention)，`?mode=live#bureau/intervention` 共用真实接口。按教育局图稿保留六项筛选、五卡、三层预警列表、对象详情与底部效果／结论／案例；列表每页8条，可导出当前筛选或勾选对象。

新接口仅教育局可用，前缀 `/api/v1/intervention`：

- `GET /options`、`GET /`（实际列表URL为前缀本身，无尾斜杠）：学校／班级／学生、筛选分页与统计。
- `GET /targets/{kind}/{id}?waveId=...`：完整对象、独立方案、行动历史、同口径测评与人工评估历史。
- `POST /targets/{kind}/{id}/transition`：制定方案、跟踪、记录行动、提交复核、退回、复核通过、结案。
- `POST /targets/{kind}/{id}/evaluations`：追加人工结论、依据及当前波次比较快照；写入均需CSRF与`expectedVersion`。
- `GET /examples`：本区域已结案且最近人工评估有效的对象；`GET /export.csv`、`GET /export.html`为授权范围内下载。

学校／班级使用独立方案，学生仍复用旧`/cases`数据和教师／学校权限。预警是已有人工建档；测评变化不代表干预因果效果，缺测及群体小样本留空，未接入自动心理风险阈值。人工评估只追加，已结案可复评但不重开。

新增迁移`i548fe215e63`（群体方案、事件、人工评估）及`j659af326f74`（新旧行动的版本顺序），执行`docker compose up -d --build api`自动迁移；当前完整迁移head见数据治理章节。原事件保留为版本0，新事件按对象版本排序，解决同秒记录顺序不稳定。前端固定5173，后端8000。

专项：`docker compose exec -T api pytest -q tests/test_intervention.py`、`E2E_URL=http://localhost:5173 node qa/intervention-feedback.mjs`，后者已纳入完整`npm run test:e2e`。脚本使用独立浏览器上下文和可识别的独立学校／班级／测评夹具，运行后清理本脚本创建的业务记录，保留验收截图与审计；不改动已有个案。完整基线、数据口径与证据见[页面设计](docs/product-design/intervention-feedback.md)。

## 教育局分析评价

入口：[分析评价中心](http://localhost:5173/#bureau/analysis)，`?mode=live#bureau/analysis` 同样使用真实接口。按波次、学段、主题和学校筛选，支持学校均分排名、同口径配对变化四象限、学段／年级分布、2–4校对比。列表搜索只过滤学校表，导出始终按上方已查询范围。学校列表每页10所；没有成绩或样本不足时显示明确空态。

服务端仅授权教育局访问本区域；接口前缀 `/api/v1/analysis`：

- `GET /options` 与 `GET /`：筛选项及聚合结果，参数 `waveId`、`stage`、`theme`、`schoolId`。固定主题 `dimension-0` 至 `dimension-5`，综合为 `overall`；动态主题ID来自波次的指标版本。
- `GET /export.csv`：完整筛选范围的学校分析CSV，带口径及比较波次，文本做公式转义。
- `POST /reports`：相同筛选JSON，服务端重算后保存不可变聚合快照；需要会话和CSRF，无有效成绩返回422。
- `GET /reports`：相同筛选下报告分页，`page`／`size`（默认10）；`GET /reports/{id}` 查看快照，`GET /reports/{id}/export.html` 下载可阅读HTML，内容转义并记录审计。

五卡显示真实报告数、含关注学生学校数、配对平均变化、分数标准差、本月生成报告。0分有效；有效／配对样本不足5不展示相应统计。最近同模式、同指标版本历史波次才可配对，不跨版本拼接；这些是描述统计，**正式增值模型与公平评价指标尚未配置**，不用于学校风险定级。报告是统计快照，不是AI生成或正式签发报告；图表可下载SVG。

新增迁移 `h437ed104d52` 创建 `analysis_reports`。更新后端后运行 `docker compose up -d --build api`，启动时自动迁移；前端固定5173、后端8000。专项验证：`docker compose exec -T api pytest -q tests/test_analysis.py`、`E2E_URL=http://localhost:5173 node qa/analysis-evaluation.mjs`；已纳入完整 `npm run test:e2e`。详细规则、设计差异与验收证据见[页面文档](docs/product-design/analysis-evaluation.md)。

## 教育局学生成长档案

入口：[学生成长档案](http://localhost:5173/#bureau/students)。默认与 `?mode=live` 使用同一真实页面，严格参照教育局设计图。按学校／学段／年级／班级／姓名学号／波次／风险筛选，列表每页15人，统计与CSV导出按完整筛选范围计算；详情含实际历史、同年级同波次比较、风险与干预记录。能力等级、年龄、全国学籍号和家校沟通没有来源时明确留空；教师评语与跟进通过真实记录接口呈现，教育局仅看汇总。没有虚构图表或自动推导心理风险。

仅教育局可用 `/api/v1/student-archives`、`/options`、`/{id}?waveId=...`、`/export.csv`，均按当前区域鉴权；旧 `/students` 接口保持兼容。切换波次不删除无成绩学生；0分与缺失值区分，不同指标版本不计算变化。完整规则、口径与证据见[页面设计](docs/product-design/student-archives.md)。新增专项 `E2E_URL=http://localhost:5173 node qa/student-archives.mjs` 已纳入 `npm run test:e2e`，使用独立上下文并固定5173。

## 数据采集与填报

入口：[教育局数据采集](http://localhost:5173/#bureau/collection)、[学校数据填报](http://localhost:5173/#school/collection)、[教师数据填报](http://localhost:5173/#teacher/collection)。默认与真实模式共用真实数据库组件。教师任务中心旧填报入口跳转到真实填报，成长任务、班级事务保持现状。

新任务关联已发布、配置完整波次。教育局跨页选择波次目标学校，学校固定本校；草稿预览后确认发布，冻结班级和学生范围。教师提交说明，学校审核／退回，全部班级通过后学校汇总；全部学校汇总后任务完成。截止日期只作逾期提示，不限制补报；通过／汇总后不可撤回。提前关闭需原因且保留进度。

列表每页20条，支持名称、学年、波次、学校、学段、状态和逾期筛选；统计计算完整筛选任务的授权班级，审核完成率按班级加权。旧单校任务保留ID、版本和原记录，学生人数未知显示“—”。旧`POST /tasks`调用仍直接发布单校任务，允许无波次；新页面使用草稿流程。

成绩导入独立于说明填报与审核，采集任务关闭后仍可向已发布波次导入；波次关闭阻止填报、审核、汇总及新成绩写入。质量卡显示真实预览校验记录，历史缺失不追溯；新批次完整错误通过分页接口查看，预览返回前100项及完整`errorCount`。

状态与草稿编辑携带`expectedVersion`，发布确认携带预览`token`；409刷新或重新预览，不自动覆盖输入。迁移版本`g326dc093c41`，锁序波次→区域采集任务→学校子任务→班级提交。设计与验收见[数据采集设计](docs/product-design/data-collection.md)。

## 波次管理

教育局入口为 [波次管理](http://localhost:5173/#bureau/waves)，学校入口为 [本校波次](http://localhost:5173/#school/waves)。默认及 `?mode=live` 模式共用真实组件；教师、学生没有管理入口。数据导入页的原创建表单改为跳转波次管理。

新建 `POST /waves` 保存为草稿，必填 `code`、`name`、`kind`、`startsAt`、`endsAt`、`stages`、`schoolIds`，可填 `note`。日期为 `YYYY-MM-DD`，类型为常规监测／学业监测／专项监测，学段可多选小学／初中／高中。列表与统计支持 `q`（名称／编码）、`academicYear`、`kind`、`status`、`stage`；分页默认 20 条。学年从 9 月至次年 8 月，以开始日期归属，默认全部学年。

编辑草稿、复制、发布、关闭及历史补齐需 `expectedVersion`。发布先调用 `/waves/{id}/preview`，确认提交返回的 `token`；名单变化返回 409，必须重新预览。发布固定目标学校、学生及其学校／学段归属，不自动创建采集任务。发布后配置固定；复制仅生成新草稿，要求新编码，不复制成绩或任务。关闭须填写 `reason`，允许提前关闭，不支持删除或重开。

完成率按已固定目标学生中有有效测评结果的人数计算；综合指数、六维或学科至少一个非空数值即有效，0 分有效，全空不计完成。学校覆盖率按至少有一名目标学生获得有效结果的学校计算。统计按完整筛选范围加权，学校只统计本校，无名单基数显示“—”。日程按单独选择的学年显示该学年相交波次，不受列表其他筛选影响。

草稿及关闭波次不能新增关联任务、提交／审核／汇总任务或导入测评。导入确认重新检查状态与目标身份，关闭与写入共同锁定波次；已提交批次仍可幂等返回，无波次任务不受影响。创建、编辑和状态操作与版本事件、审计同事务提交。

迁移保留原波次和测评分数，旧波次版本为 1，标记“历史配置待补齐”，补齐前沿用原区域写入规则且不显示虚构完成率。教育局用 `/preview` 携带 `configuration` 预览，再用 `/configure` 携带同一配置与令牌确认；历史编码固定，目标名单必须纳入已有任务和测评涉及的学生。开发种子的历史演示波次也使用该标记。

## 指标体系与动态测评

本地目录内容维护（2026-10-28）：当前试用目录包含6主题、12维度、18指标、6个线下采集记录工具。内容定义在 `backend/app/indicator_catalogue.py`；指标和工具初始为“试运行”，不会自动发布或生成学生成绩。采集方式、频率、原值范围、缺失处理、用途与参考依据均写入数据库；责任部门为建议归口，目录维护负责人使用已有教育局账号。完整内容与验证见[指标体系设计](docs/product-design/indicator-system.md)。

维护命令只在明确指定的区域执行，不随服务启动自动运行；先预览：

```sh
docker compose exec -T api python -m app.curate_indicators --region westlake --actor bureau_demo
```

确认预览后，执行时传入本次返回的 `revision`，指定一个尚不存在的备份文件（将下方 `REVISION` 替换为实际数值）：

```sh
docker compose exec -T api python -m app.curate_indicators --region westlake --actor bureau_demo --apply --expected-revision REVISION --backup /tmp/indicator-catalogue-before.json
docker compose cp api:/tmp/indicator-catalogue-before.json docs/product-design/evidence/indicator-catalogue/before-configs.json
```

首次执行的原始备份已经保存在上述项目路径，后续执行务必更换两处文件名，不覆盖原始备份。脚本在同一事务内软归档明确命名的E2EI配置、添加缺少的试用条目并记录审计；重复执行保留用户对现有试用条目的修改。软归档配置保留原ID、编码与字段，只从当前管理／引用／发布中排除；发布快照和学生结果不重算。恢复时由维护人员依据备份恢复选定归档项的payload和原状态，递增配置与区域修订并记审计，不回退全库修订号，不删除新目录或修改历史快照。

`qa/indicator-system.mjs` 现在在结束时仅归档本次E2EI批次的目录配置，保留其历史测试波次和结果，避免反复验收污染当前目录。目录展示专项：`E2E_URL=http://localhost:5173 node qa/indicator-catalogue.mjs`，只读核对配置，覆盖默认／live及两种桌面尺寸。

教育局入口为 [指标体系](http://localhost:5173/#bureau/indicators)，指标测评结果整合进现有栏目标签，不单独增加侧栏菜单：教育局／学校在“波次管理”，教师在“学生成长档案”，学生在“学业表现”。波次详情及真实测评历史可直接进入对应结果标签，保留波次／学生条件；旧 `#角色/indicator-results` 地址兼容跳转。默认与真实模式共用真实组件；学校、教师、学生只读取各自有权查看的测评，不能管理指标库。

指标库点击指标名称或所在行即可切换右侧详情；名称支持键盘 Enter／Space 操作，行内操作列仅保留“编辑”。工具与主题卡片仍有独立“查看”入口。

先创建并启用主题、维度、工具及指标，再预览／确认发布版本；新配置默认试运行。指标编码以字母开头，仅包含字母、数字、下划线和短横线，区域内唯一，创建后固定。负责人从本区域账号中搜索分页选择。主题维度和工具均支持管理；工具题数只是目录登记，不包含答题功能。版本发布的 `expectedVersion` 使用 `/indicators/summary` 返回的区域库 `revision`；预览 `token` 确认时重新检查。各配置编辑／启停使用自身 `version`。

波次新增 `assessmentMode`（`fixed`／`indicators`）和 `indicatorVersionId`。新建弹窗默认指标模式，也可显式选择原固定成绩；API省略字段仍按固定成绩兼容。动态模式选择本区域已发布版本，发布后固定口径。历史波次保持固定成绩，不能补绑版本或重算旧成绩。

核心／诊断指标配置数值上下界与正反向；核心正权重按主题内归一，再按主题正权重归一汇总。主题缺任一适用核心结果不出主题分，缺主题不出综合分；诊断只展示标准分，背景数值／文本／单选只展示原值。十进制计算，中间不舍入，最终两位小数。任一核心／诊断有效数值即计测评完成，0有效，背景不计完成；完整计分状态另列。

指标配置导入用 `kind=indicators`，学段／枚举选项以 `|` 分隔，填写已有主题、维度、工具编码与负责人账号。动态测评导入用 `kind=dynamic-assessments&waveId=...`，模板下载 `/imports/template/dynamic-assessments?waveId=...`。每个文件一个波次、一学生一行；全部指标列必须保留，空格清空该项。预览显示计分结果，确认重查波次状态、名单与结果修订，发生变化返回409要求重新预览。动态和固定模板不能混用，已提交批次幂等返回。

动态原值与汇总存于独立测评表，旧成绩／六维／学科数组不修改。学生历史返回 `assessmentMode`、版本标识和 `indicatorResult`；动态综合分通过相同读取口径用于档案、汇总和导出。`/summary` 的 `scoreGroups` 按当前最近结果版本分组，存在多种口径时 `averageScore` 为空；真实总览展示分组均分。迁移版本为 `f215cb982b30`，原波次自动保留 `fixed`，不自动生成演示指标。

## 学校管理员 · 干预反馈

入口：[学校干预反馈](http://localhost:5173/#school/intervention)，默认与 `?mode=live#school/intervention` 共用真实页面。按学段、年级、班级、预警级别、主题、状态和姓名／学号查询本校学生个案；支持8条分页、完整方案与行动记录、校内监测参照、退回跟踪／复核通过／结案、CSV和HTML导出。学校总览待办的 `?record=<caseId>` 可精确定位个案。

前缀 `/api/v1/school-intervention`：

- `GET /options`、`GET /`：本校选项、分页列表和完整筛选范围统计。参数 stage/grade/classId/risk/topic/status/q/page/size。
- `GET /cases/{caseId}?waveId=...`：真实个案、完整方案、事件与本校可访问波次的监测对照。
- `POST /cases/{caseId}/transition`：action/note/expectedVersion，需CSRF；学校仅记录行动、退回、通过、结案。
- `GET /export.csv?selected=...`：勾选或全筛选CSV；`GET /export.html`：当前筛选即时报告。

角色和学校均由会话校验，外校个案／班级／波次404；其他角色403。教师继续用原 `/cases` 制定方案、跟踪并提交复核，与学校端共享版本、状态和事件；409保留输入，刷新后核对再提交。学校不能新增教育局人工效果评估、管理群体方案或重开已结案个案。无新增迁移，更新后重建API镜像。正式自动预警、因果效果模型和签发未实现。

详见[完整设计与实际验收](docs/product-design/school-intervention.md)。专项 `E2E_URL=http://localhost:5173 node qa/school-intervention.mjs` 已纳入全项目E2E；前端仍只用5173，API8000。

## 学校管理员 · 分析评价

入口：[学校分析评价](http://localhost:5173/#school/analysis)，默认与 `?mode=live#school/analysis` 共用真实页面。学校总览快捷入口及live侧栏已开放。复用已验收分析页布局，按本校波次、学段、年级、班级、主题查询；提供班级排名、配对变化、年级／学段分布、2–4班对比和报告快照。列表搜索只过滤本表；CSV导出完整查询范围，SVG导出当前图表，HTML导出保存的快照。

独立前缀 `/api/v1/school-analysis`：

- `GET /options`、`GET /`：本校筛选和统计；参数 waveId/stage/grade/classId/theme。
- `GET /export.csv`：当前查询范围的全部班级及统计口径。
- `POST /reports`、`GET /reports`：生成与分页查询报告（page/size）；写入需CSRF。
- `GET /reports/{id}`、`GET /reports/{id}/export.html`：不可变快照及HTML导出。

仅学校管理员可用，学校来自会话；外校班级／波次／报告返回404。0分有效、缺测不补零，有效或配对样本不足5不展示对应统计；最近同模式同版本的可访问波次用于比较，不跳过空波次。报告保存学校和类型，人员转校不转移历史报告归属，教育局报告列表和首页动态不混入学校报告。无新增迁移，更新后运行 `docker compose up -d --build api`；前端保持5173，API保持8000。

详见[学校分析完整设计与实际验收](docs/product-design/school-analysis.md)。正式增值／公平模型和报告签发仍未实施；学校报表中心现已接入，兼容本页历史报告。

## 学校管理员 · 学校总览

入口：[学校总览](http://localhost:5173/#school/overview)，默认与 `?mode=live` 共用真实页面。保留设计图的五张统计卡和三行面板：本校学生／班级、监测完成率、关注学生、主题均分，同版本趋势、年级前后均分、雷达、班级热力、关注名单、真实任务与待办。学年筛选波次，学段／年级／班级关键词筛选当前名册；无波次、缺测、低样本明确留空，0分计入。地图、正式通知暂未接入；学校分析与报表中心已开放。

新增只读 `/api/v1/school-overview`、`/options`、`/work`，仅学校管理员可访问，学校ID固定来自登录身份；跨校波次404、其他角色403。任务与待办覆盖本校全范围，关闭的采集／波次不生成可处理采集待办。详情跳转真实填报或干预页面，未关联采集主任务的历史记录不构造无效详情ID。现有summary接口保持兼容，无新增数据库迁移。

更新后端：`docker compose up -d --build api`；前端只使用5173，API8000。专项：`docker compose exec -T api pytest -q tests/test_school_overview.py`、`E2E_URL=http://localhost:5173 node qa/school-overview.mjs`；已加入完整E2E（现10组）。专项创建独立区域／学校账号及真实测评，结束清理本次记录，证据保存在项目内。公共外框回归：`E2E_URL=http://localhost:5173 node qa/school-shell.mjs`。详细基线、图稿差异与实际验收见[学校总览设计](docs/product-design/school-overview.md)。

## 验证

2026-10-21 教育局收尾：完整九组E2E、后端79项及真实密集数据验证通过，见[设计索引与验收证据](docs/product-design/README.md)。额外复现完整成长轨迹与分析图表：

```sh
BUREAU_FINAL_ACCEPTANCE=1 E2E_URL=http://localhost:5173 node qa/bureau-dashboard.mjs
```

此专项复用驾驶舱种子建立独立区域（8校／86人／多波次），通过真实MySQL/API驱动首页、档案和分析，不mock成功响应。结束清理本次区域与账号，保留既有开发数据；截图与记录保存到 `docs/product-design/evidence/bureau-final-acceptance/`。

```sh
npm test
npm run build
cd backend && ../.venv/bin/pytest -q
cd ..
E2E_URL=http://localhost:5173 npm run test:e2e
```

波次下方三栏的只读专项回归使用独立浏览器上下文及隔离 API 夹具，覆盖日期边界、分页、切换、错误重试与布局断点，不需要登录或写入开发库：

```sh
E2E_URL=http://localhost:5173 node qa/wave-panels.mjs
```

截图与检查记录默认保存到 `/tmp/edumetrics-wave-panels/`，可用 `WAVE_QA_ARTIFACT` 指定目录；产品设计及本轮实际证据见 [波次管理设计](docs/product-design/wave-management.md)。

后端本地测试需要 Python 3.12 环境及 `pip install -r backend/requirements.txt`。端到端测试要求 Docker API、虚构演示数据、Vite 开发服务器以及 Chrome；桌面浏览器按 1366 × 900、1672 × 941 验收。必须显式设置 `E2E_URL=http://localhost:5173`，测试脚本默认地址也为 5173，并拒绝其他前端端口；禁止将 `E2E_URL` 指向其他前端端口。Chrome 可通过 `CHROME_BIN` 配置，API 部分可通过 `API_URL` 配置。测试会在开发库创建带 `E2E-` 标识的学生、任务、干预和账号记录，用于真实 MySQL 的跨角色验收；请勿对正式库运行。

## 教师端共享业务与专属入口

教师七个主页面默认与live共用真实实现，数据填报和指标结果继续复用共享页面。列表、详情、统计、导出及报告均按本区域／学校／当前负责班级限制；消息额外限制本人会话，分析报告限制本人创建及当前授权。教师不继承学校复核结案或教育局管理权限。

- 班级管理：`/api/v1/teacher-classes`，负责班级名册、画像、趋势、学生详情及CSV。
- 成长档案：复用`/api/v1/student-archives`教师分支；`#teacher/students?q=<学号>&waveId=<波次ID>`支持定位，从档案建个案后进入`#teacher/intervention?record=<个案ID>`。
- 分析评价：`/api/v1/teacher-analysis`，选项、班级／学生聚合、CSV、本人报告历史及HTML下载；复用学校统计及快照机制。
- 干预反馈：`/api/v1/teacher-intervention`提供选项、列表、详情、CSV／HTML；写入继续使用`/cases`状态机。失败后在弹窗刷新最新状态并保留草稿，核对后手动提交。
- 任务与消息：`/api/v1/teacher-operations/tasks`、`/tasks/export.csv`、`/contacts`、`/threads`；任务附件使用`/api/v1/tasks/{taskId}/attachments`及私有下载接口，教师维护、学生按成长任务权限下载。写入复用原任务及会话接口。填报按授权班级记录计数，跳共享采集页。任务附件迁移为`q12f8a31c7e`；任务发布后编辑新增`r13a4d9e621b`，批量审核新增`s14b7eac209f`，逐条审核留痕新增`t15c8bfa310d`（当前head），API启动自动升级。

专项：`E2E_URL=http://localhost:5173 node qa/teacher-classes.mjs`、`E2E_URL=http://localhost:5173 node qa/teacher-modules.mjs`、`E2E_URL=http://localhost:5173 node qa/class-daily.mjs`、`E2E_URL=http://localhost:5173 node qa/class-homework.mjs`、`E2E_URL=http://localhost:5173 node qa/task-attachments.mjs`；教师专项均已纳入完整`E2E_URL=http://localhost:5173 npm run test:e2e`。教师外框另执行`qa/teacher-shell.mjs`。使用独立浏览器上下文与测试夹具，环境始终固定5173／8000。

家长身份、通知群发、正式评价模型等仍未接入。班级资料、学习分组、座位编排、出勤、课堂表现、作业提交率、趋势查看与CSV导出已开放；任务附件已接入教师任务详情和学生成长任务详情。评语／跟进新增迁移见下节；实施、验收及剩余问题见[产品设计索引](docs/product-design/README.md)。

## 班级资料、学习分组与座位编排

入口：[教师班级管理](http://localhost:5173/#teacher/classes)，默认／live共用真实数据。原“班级画像 → 编辑”“调整分组”“编辑座位”按钮已开放。资料仅编辑建班日期、口号、简介；每名学生至多一个当前小组、一个座位，允许未分组／未安排。分组支持批量分配，座位支持1–12排／列与清空；缩小布局及删除有成员的小组先确认。

当前负责该班的教师共同维护，写入要求登录、CSRF、expectedVersion、rosterToken、requestId UUID和变更说明reason；配置或名册变动返回409，界面保留草稿，核对最新内容后手动合并再提交。所有修改保留事务审计与快照。学校／教育局／学生未增加写入权限；这里的教师负责关系不等于独立班主任身份。

- `GET /api/v1/class-management/{classId}`：当前资料、分组、座位、名册及版本。
- `PUT /{classId}/profile`、`PUT /{classId}/groups`、`PUT /{classId}/seats`（上述前缀下）：分别保存资料、整套分组、整套座位。
- `GET /{classId}/events?page=1`：每页10条变更元信息，不返回历史名册快照。
- `teacher-classes/students` 与 `export.csv` 新增 groupId 参数（小组UUID，ungrouped表示未分组）；名册／详情返回 groupName、seatNo、seatLabel，CSV末尾追加三列。

迁移 `m98cd2659207` 在 `l87bc1548196` 后新增 `class_management`、`class_management_events`，旧班级默认空配置，不迁入演示值，无新增依赖。按原命令 `docker compose up -d --build api` 更新，启动自动执行 Alembic；前端固定5173、API8000。

专项：`docker compose exec -T api pytest -q tests/test_class_management.py tests/test_teacher_classes.py`；`E2E_URL=http://localhost:5173 node qa/class-management.mjs`。已纳入完整 `E2E_URL=http://localhost:5173 npm run test:e2e`。完整设计、边界、执行结果及证据见[班级管理](docs/product-design/teacher-classes.md)。本阶段不包含通知群发。

## 教师班级出勤、课堂表现与作业提交率

入口沿用[教师班级管理](http://localhost:5173/#teacher/classes)的“班级出勤／课堂表现”卡片。当前负责班级教师可按上海日期逐人记录出勤状态（出勤、迟到、请假、缺勤、未记录）及课堂表现1–5分和备注；未记录不进入出勤率分母。页面展示近7天出勤率、记录天数和课堂表现平均分，并根据当前班级成长任务目标展示作业提交率（待审核和已通过均计入已提交）。

接口为`/api/v1/class-management/{classId}/daily`（GET／PUT）及`/daily/summary?days=7`；作业提交率随班级概览返回。保存带`expectedVersion`、`rosterToken`和`requestId`，按当前教师班级、名册和日期做权限、并发与幂等校验；所有修改写入通用审计。迁移为`p11ef4871429`。专项：`docker compose exec -T api pytest -q tests/test_class_daily.py tests/test_class_homework.py`、`E2E_URL=http://localhost:5173 node qa/class-daily.mjs`、`E2E_URL=http://localhost:5173 node qa/class-homework.mjs`；桌面验收仍固定5173／8000。

本阶段实际验收：后端全量160项、前端35项、生产构建、出勤6项、作业5项及趋势导出2项浏览器检查通过；当前完整27组E2E单次命令通过（退出码0）。趋势入口为教师端班级管理页“班级出勤／课堂表现”卡片中的“趋势与导出”，导出范围为近31天并写入审计记录。

## 教师评语与成长跟进

入口为教师／学校／教育局的现有学生成长档案。教师在右侧“教师评语 / 成长跟进”点击“查看 / 记录”，可新建评语或跟进；本人记录支持编辑、完成跟进、撤回及版本历史。学校只读本校内容及历史，教育局仅显示数量与进度；学生端不开放。已完成跟进内容锁定，撤回不可恢复。记录与测评波次独立，不影响成绩、风险或干预状态。

接口前缀 `/api/v1/student-records`：
- `GET /students/{studentId}/summary`：三种管理／教师角色的授权汇总，教育局不返回正文。
- `GET /students/{studentId}?page=1`、`POST /students/{studentId}`：列表／教师创建，列表每页 5 条。
- `GET /{recordId}`、`PATCH /{recordId}`：详情／作者编辑；类型不可变，编辑需 reason。
- `GET /{recordId}/history?page=1`：学校或作者查看版本快照。
- `POST /{recordId}/complete`、`POST /{recordId}/withdraw`：作者完成／撤回，分别需要 result／reason。

创建携带 requestId UUID；同作者同请求幂等，内容不同返回409。其余写入携带 expectedVersion；冲突后保留草稿、加载最新版本，需核对后重新提交。所有接口使用已有 Cookie 登录和写操作 CSRF。每次请求重新验证当前负责班级／学校；跨校转学不自动转交旧校正文。

新增 Alembic 迁移 `l87bc1548196`（前驱 `k76ab0437085`），创建 `student_records`、`student_record_events`，无新增依赖。更新后端执行 `docker compose up -d --build api`，容器启动自动执行 `alembic upgrade head`；前端复用5173，API8000。本地本次因 PyPI 超时，复用了依赖完全一致的已有 API 镜像并复制源码重建；迁移已在真实 MySQL 执行，不要求生产沿用该临时构建方式。

专项：`docker compose exec -T api pytest -q tests/test_student_records.py`；`E2E_URL=http://localhost:5173 node qa/student-records.mjs`。已纳入20组 `E2E_URL=http://localhost:5173 npm run test:e2e`，使用独立账号／区域和浏览器上下文，结束清理测试数据。完整规则和实际验收见[教师学生档案](docs/product-design/teacher-student-archives.md)，证据在 `docs/product-design/evidence/student-records/`。

## 班主任／教师 · 我的工作台

入口：[我的工作台](http://localhost:5173/#teacher/workbench)，默认与 `?mode=live#teacher/workbench` 共用真实页面。按学年、负责班级和发展波次查询；五卡、发展趋势、重点关注、当前待办、素养雷达、未结案摘要和师生消息采用真实数据。支持关注搜索／主题、任务分类、分页和只读详情；消息预览不标记已读。教师公共外框统一，避免工作台与业务页切换尺寸变化。

只读接口 `/api/v1/teacher-workbench/options` 与 `/api/v1/teacher-workbench?waveId=&classId=`，仅教师可用；学校、班级授权及消息会话归属由服务端校验。越权班级／波次404，非教师403；没有负责班级返回正常空态。0分有效、缺测不补零，少于5个有效样本隐藏均值，趋势只比较同模式同版本可访问波次。今日待办取上海日期，任务／个案／消息为当前状态，不随所选波次回溯。

正式通知、家长消息和全年级教师基准未接入；教师分析入口已启用，七个主模块默认／live均进入同一真实组件。无需新迁移或依赖；更新后端执行 `docker compose up -d --build api`，前端仍固定5173、API8000。完整设计与实际验收见[教师工作台](docs/product-design/teacher-workbench.md)。

专项：`docker compose exec -T api pytest -q tests/test_teacher_workbench.py`、`E2E_URL=http://localhost:5173 node qa/teacher-workbench.mjs`；后者已加入完整 `npm run test:e2e`（20组）。外框回归：`E2E_URL=http://localhost:5173 node qa/teacher-shell.mjs`。使用独立浏览器上下文，本次专属数据库夹具在结束时清理；证据保存在页面设计目录。

## 部署边界

正式部署须设置独立 MySQL 凭据和 `DATABASE_URL`、`SESSION_SECURE=true`，经 HTTPS 反向代理访问，并定期执行加密备份与恢复演练。数据库只允许应用和运维账户访问；备份、日志和导出文件按本单位学生数据保留制度管理。当前 Docker Compose 是本地开发配置，不包含 HTTPS 终止、自动备份和外部身份系统接入。单次导入上限为 10 MB / 10000 行；大批量异步导入、SSO、家长端、外部主数据对接与大规模异步治理、动态权限配置和高级报表留待下一阶段。

正式 HTTPS、独立凭据、安全会话、加密备份／恢复演练、审计留存及敏感字段访问策略仍需落地；预发布部署验收与完整状态流转并发压力测试仍待执行。已有本地关闭／写入并发验收不替代这些部署检查。

### 学校管理员报表中心

入口：[报表中心](http://localhost:5173/#school/reports)，默认／`?mode=live`共用真实API，学校总览快捷入口已开放。左侧列表保留报告名称／类型／时间／状态，右侧预览固定快照；支持监测分析和学生干预跟进两类模板，分析评价已保存报告自动可见。

接口前缀 `/api/v1/school-reports`：GET `/options`；GET 根路径（kind/q/page/size）；POST 根路径（kind与对应analysis或intervention筛选，需要CSRF）；GET `/{id}`、`/{id}/export.html`、`/{id}/export.csv`。学校归属由会话固定，详情／导出再次授权；历史数据修改不会改变快照。空成绩／空个案422，个案超过10000条413。两类模板的字段及统计口径见[完整设计与验收](docs/product-design/school-reports.md)。

HTML／CSV来自保存快照；打印只含当前报告，浏览器可保存PDF；无服务端PDF、签发、定时生成或发送功能。复用现有AnalysisReport，无新迁移／依赖。更新后端执行 `docker compose up -d --build api`；前端固定5173，后端8000。专项 `docker compose exec -T api pytest -q tests/test_school_reports.py`、`E2E_URL=http://localhost:5173 node qa/school-reports.mjs`，已纳入 `npm run test:e2e`。

## 学生端第一阶段

入口：[我的首页](http://localhost:5173/#student/overview)，默认与`?mode=live`共用四个正式页面。登录学生账号后只访问本人数据：

- 首页：本人最近测评、待处理与已通过任务、可用会话的未读老师消息；待办直接定位任务详情。
- 学业表现：真实波次切换、固定学科、个人历史与同模式／同指标版本比较；0分保留，缺失显示“—”，指标版本结果沿用原标签页。
- 成长任务：本人状态统计、名称／状态／逾期筛选、8条分页；开始、提交、退回后补交；任务审核意见可见，待审核与通过后只读。提交沿用版本校验，失败保留输入。
- 互动反馈：负责教师会话、文本发送、已读与100条历史分页；多教师无既定会话时需学校确认归属，停用或失去当前班级关联的教师不可继续访问会话正文。

学生只读聚合接口为`/api/v1/student-portal/overview`、`/tasks`、`/tasks/{id}`、`/contact`，写入继续复用`/tasks/{id}/transition`与`/threads`相关接口，无新表或数据库迁移。所有学生聚合请求都按会话身份绑定本人，非学生403，失效绑定404。

第一阶段的成长档案、综合素养占位页已被下方第二阶段真实实现替换。教师评语与成长跟进仍仅教师／管理端可见；徽章或家长体系未开放；私人附件已在下方第三阶段补齐。设计与实际验收见[产品设计目录](docs/product-design/README.md)，新增专项为`qa/student-portal.mjs`，已加入完整E2E命令。

学生端本轮实际验证：后端全量146项（含5项新增专项）、前端35项、生产构建、学生专项33项检查与完整21组E2E单次命令全部通过；默认／live、1672×941和1366×900使用Playwright／Chrome验证，证据见[学生专项目录](docs/product-design/evidence/student-portal/)。手机及其他浏览器未作本轮专项验收。


## 学生端第二阶段：成长档案与综合素养

入口：[我的成长档案](http://localhost:5173/#student/archive)、[综合素养](http://localhost:5173/#student/literacy)，默认／live共用正式页面。

- 成长档案：本人基础资料、测评历史、已通过任务入口，以及自主成长感悟／活动经历。记录支持标题查询、类型筛选、8条分页、查看全文、新增、编辑和删除。
- 综合素养：真实固定六维或指标版本主题、同口径前次变化与历史；主题按ID匹配，不跨版本比较，不将缺失补成0。活动区域与档案页共享同一份私人记录。
- 自主记录仅本人账号及绑定学生可见，明确“未经教师审核”，不进入正式成绩、风险、教师审核或管理端档案。教师内部评语仍不对学生公开。

接口 `/api/v1/student-portal/entries`：GET（kind/q/page/size）分页及类型计数；POST创建（客户端UUID、kind/title/occurredOn/category/body）。`/entries/{id}` GET详情、PATCH编辑（expectedVersion）、DELETE删除（query expectedVersion）。创建幂等、编辑／删除版本保护、字段白名单、上海日期校验；保存失败保留草稿，冲突可手动载入最新记录。删除清除标题正文，保留防止重试复活的标记。

新增迁移 `n09de3760318` 创建 `personal_growth_entries`，不迁移旧原型数据。更新部署执行 `docker compose up -d --build api`（启动时自动 `alembic upgrade head`）；前端仍固定5173，API8000。专项：`docker compose exec -T api pytest -q tests/test_personal_growth.py` 和 `E2E_URL=http://localhost:5173 node qa/student-development.mjs`，已纳入22组完整E2E命令。页面完整基线、实际验收及非目标见[成长档案设计](docs/product-design/student-growth-archive.md)、[综合素养设计](docs/product-design/student-literacy.md)。

第二阶段实际验收：150项后端、35项前端、构建、本轮14条专项检查（含两页8个双模式双桌面组合）及完整22组E2E单次命令全部通过（退出码0）。覆盖真实记录CRUD、刷新与跨页同步、创建幂等、409草稿、删除确认、固定／动态测评及版本隔离。证据见[专项检查](docs/product-design/evidence/student-development/checks.json)与[完整回归日志](docs/product-design/evidence/student-development/e2e-full.log)。

## 学生私人记录附件

入口沿用成长档案／综合素养的记录详情。先保存记录，再打开详情选择PNG、JPG/JPEG或PDF；每个文件≤5MiB、每条记录≤5个、每账号有效附件总计≤50MiB。附件上传和删除独立保存，正文有未保存修改时需先保存；待上传文件会保护关闭／离开操作。下载须有效会话且账号及学生归属一致，管理端不可访问；无公开链接或浏览器内预览。

接口 `/api/v1/student-portal/entries/{entryId}/attachments`：GET元数据／当前记录版本与限额；POST multipart（file、id、expectedVersion），返回 `{entry,items,limits}`；`/{attachmentId}/download` GET私有下载；`/{attachmentId}?expectedVersion=...` DELETE，返回更新后状态。旧记录返回`attachmentCount:0`，正文接口增加该只读字段；编辑请求仍只发送原有可编辑字段，不回传只读字段。网络丢响应重试幂等，版本变化409，格式／条数／容量限制422，文件或请求过大413。数据与成绩、任务审核独立。

迁移`o10ef4871429`增加附件表和记录附件数，MySQL以MEDIUMBLOB存储文件内容，列表延迟读取内容；文件及元数据在同一数据库事务内提交。删除附件／记录即清空在线库中的文件内容，备份按部署方制度保留。备份／恢复沿用MySQL流程，无新目录挂载；部署MySQL的`max_allowed_packet`应至少16MiB（含二进制转义开销）。更新后端执行`docker compose up -d --build api`，自动升级迁移；前端5173，API8000不变。

专项：`docker compose exec -T api pytest -q tests/test_growth_attachments.py tests/test_personal_growth.py`；`E2E_URL=http://localhost:5173 node qa/student-attachments.mjs`。附件专项阶段为23组完整端到端命令；截至2026-10-25，后端156项、前端35项、构建和附件专项13条检查通过，随后接入教师班级日常管理后的完整27组命令也已通过（退出码0）；实际最终结果见[成长档案设计](docs/product-design/student-growth-archive.md)。学生私人附件不会对教师公开；活动审核、认证徽章未开放；成长任务附件由教师维护、学生按任务权限下载，详见[教师任务中心](docs/product-design/teacher-tasks.md)。


## 教师任务发布后编辑

入口：教师端 → 任务中心 → 查看详情 → 编辑任务；同一详情的“修改记录”查看前后内容、原因、操作者与时间。成长任务／班级事务未结束时可修改名称、要求和截止日期，班级、类型和目标保持固定，保留所有提交和审核记录；学生只读最新任务要求，内部修改原因／历史不向学生开放。全部成长记录通过、事务完成或波次关闭后不可编辑。

读取当前编辑状态与历史：`GET /api/v1/tasks/{taskId}/editing?page=1`（每页5条）；保存：`PATCH /api/v1/tasks/{taskId}`，字段为`name`、`note`、`dueDate`、`reason`、`expectedVersion`和UUID `requestId`。编辑与附件维护共享Task版本；409时界面保留草稿，核对最新内容后再保存。迁移`r13a4d9e621b`创建`task_edit_events`，无需回填旧记录。更新API执行`docker compose up -d --build api`自动迁移；仍使用前端5173／API8000。

专项命令：`docker compose exec -T api pytest -q tests/test_task_editing.py tests/test_task_attachments.py`；`E2E_URL=http://localhost:5173 node qa/task-editing.mjs`。完整`E2E_URL=http://localhost:5173 npm run test:e2e`现含28组脚本。2026-10-26实际执行：后端175项、前端35项、构建、8条浏览器专项及完整28组E2E单次命令全部通过，退出码0；结果与证据见[教师任务中心](docs/product-design/teacher-tasks.md)。


## 教师成长任务批量审核

入口：教师端 → 任务中心 → 成长任务详情 → 跨页勾选待审核记录 → 批量通过／批量退回。每页8条，同一任务累计最多50份；翻页保留选择，完整名单支持逐人移除，全选／取消本页只影响当前页。核对全部所选正文并填写统一审核说明后确认；说明按原成长任务规则向对应学生显示。任一记录已变更或无权限时整批不处理，保留说明；刷新后重新选择。成功刷新详情与待审核统计，不改变学生提交正文或成绩。

接口：`POST /api/v1/tasks/{taskId}/reviews/batch`，载荷为`action`（审核通过／退回修改）、`note`、`expectedTaskVersion`、UUID `requestId`和`targets: [{id, expectedVersion}]`；最多50条，不允许重复ID或跨任务目标。按Task与每条Submission版本验证、整批事务提交，相同请求幂等返回。新迁移`s14b7eac209f`创建`task_review_batches`，API更新运行`docker compose up -d --build api`自动迁移；前端仍为5173，API8000。

专项：`docker compose exec -T api pytest -q tests/test_task_batch_review.py`；`E2E_URL=http://localhost:5173 node qa/task-batch-review.mjs`。完整E2E现含29组脚本；2026-10-26单次完整命令全部通过（退出码0），后端186项、前端35项、构建和8条浏览器专项也通过。实际验收与证据见[教师任务中心](docs/product-design/teacher-tasks.md)。


跨页审核专项：`E2E_URL=http://localhost:5173 node qa/task-cross-page-review.mjs`，完整E2E现含30组脚本。前端名单与服务端共同限制最多50份；刷新详情会明确提示清空全部跨页选择并保留审核说明。分页失败保留名单，重试成功后再继续操作；不自动选取未浏览的页面，不自动分批。无需新增迁移。2026-10-26构建、前端35项、后端审核专项11项、浏览器专项5条及完整30组E2E单次命令全部通过，退出码0。详细证据见[教师任务中心](docs/product-design/teacher-tasks.md)的跨页审核章节。


## 教师批量审核记录查询

入口：教师端 → 任务中心 → 成长任务详情 → 批量审核记录。按全部／通过／退回筛选，每页5批；展开查看审核时间、操作者、统一说明、名单、当次结果、前后版本和当时提交正文。返回任务详情保留跨页选择和审核说明。

只读接口：`GET /api/v1/tasks/{taskId}/reviews/batches?page=1&action=审核通过`（action也可为空或退回修改）、`GET /api/v1/tasks/{taskId}/reviews/batches/{batchId}`。教师仅可查看完整名单仍在当前权限范围的批次；学校／教育局按原任务历史范围读取，学生禁止。任务／波次关闭后仍可只读。本轮管理端只提供接口，无独立页面。

新批次在现有结果JSON中保存姓名、学号、操作者和提交正文快照，学生重交不覆盖；旧批次标明当前姓名资料及缺失正文，不用当前正文冒充历史。无需新增迁移。接口列表只加载摘要，展开后才读取单批快照；保持原幂等审核协议。

专项命令：`E2E_URL=http://localhost:5173 node qa/task-review-history.mjs`，已加入完整E2E（31组）。实际验收与边界见[教师任务中心](docs/product-design/teacher-tasks.md)的批量审核记录章节。

2026-10-26实际验收：生产构建、35项前端测试、195项后端测试、5条双模式／双桌面浏览器专项及完整31组E2E单次命令全部通过，退出码0。测试夹具已清理；旧批次正文不可恢复，逐条审核历史／撤销／通知群发及管理端独立页面仍未实现。


## 教师逐条审核记录

入口：教师端 → 任务中心 → 成长任务详情 → 逐条审核记录。仅展示本功能启用后保存的单独通过／退回操作，每页5条并支持操作筛选；保存当时的学生姓名／学号、审核人、正文、审核说明和前后版本，学生重交或资料更名不覆盖快照。批量操作仍在“批量审核记录”中查看；旧AuditLog无法还原完整内容，不回填。

接口：`GET /api/v1/tasks/{taskId}/reviews/individual?page=1&action=审核通过`，action也可为空或退回修改。写入沿用原`/tasks/{taskId}/transition`，与审核结果同事务保存；失败／409不新增历史。教师沿当前提交对象权限，学校／教育局按原任务历史范围只读，学生403；关闭任务／波次仍可读。管理端本轮无独立展示页面。

新增迁移`t15c8bfa310d`，本地API已自动升级。专项：`E2E_URL=http://localhost:5173 node qa/task-individual-review.mjs`；完整E2E现含32组。详细结果见[教师任务中心](docs/product-design/teacher-tasks.md)末节。

2026-10-26实际验收：构建、35项前端测试、204项后端测试、6项浏览器专项及完整32组E2E单次命令全部通过（退出码0），MySQL迁移与级联清理已验证，teacherqa账号剩余0。只覆盖桌面；早期逐条审核无法恢复完整快照。


## 学校班级日常管理

入口：学校端 → 班级监测 → 日常管理。按学段、年级、班级、名称和日期查询本校班级，查看班级资料、学习分组、座位编排、出勤与课堂表现、14／31日趋势以及资料／分组／座位维护记录；支持筛选班级摘要、按日学生明细和趋势CSV导出。全局班级搜索同步作用于当前日常视图。无测评波次也可使用，默认与live共用真实数据库。

学校只读查询、统计与导出，教师维护同一份数据；不开放学校校正写入。出勤包含迟到，未记录不计缺勤或分母；全校统计先合计人数与评分再计算。成长任务提交率独立于所选日期，表示当前名册非草稿成长任务的目标提交比例（待审核／已通过计已提交），不代表全部学科作业；历史按当前名册回看。

学校专用接口 `/api/v1/school-class-management`：`GET /options`、列表（`stage/grade/classId/q/recordDate/page`）、`/export.csv`、`/{classId}`、`/{classId}/events?page=`、`/{classId}/daily?recordDate=&q=&attendance=&page=`、`/{classId}/daily/export.csv`、`/{classId}/daily/trend?recordDate=&days=`及`/{classId}/daily/trend/export.csv`。班级列表每页12条、学生明细与维护历史每页10条；接口强制学校和区域权限，教师／学生／教育局不可调用学校专用路由，学校不可调用教师写入。导出转义CSV并记审计。

本轮无新增迁移，head保持`t15c8bfa310d`。更新API镜像：`docker compose up -d --build api`；前端仍固定5173、API8000。专项：`docker compose exec -T api pytest -q tests/test_school_class_management.py tests/test_class_management.py tests/test_class_daily.py`；`E2E_URL=http://localhost:5173 node qa/school-class-management.mjs`。专项已加入完整33组`E2E_URL=http://localhost:5173 npm run test:e2e`。2026-10-26实际验收：构建、35项前端、214项后端、6条浏览器专项及完整33组E2E单次命令全部通过（退出码0）；结果见[班级监测设计与验收](docs/product-design/class-monitoring.md)。


## 学生提交附件、管理端任务历史与干预方案调整

学生：成长任务 → 查看并处理 → 我的提交附件。支持PDF、PNG/JPG、Word、Excel，单文件≤5MiB、最多5个有效文件／25MiB，单份提交累计留存材料≤100MiB。上传独立保存、文字说明仍必填，提交后冻结，退回后可重新整理；教师和管理端看不到未提交材料，正式提交及审核历史保存附件清单，旧已提交文件移除后仍保留历史下载。未提交文件删除清空在线内容，正式提交材料及数据库备份按部署方制度保留；无公开链接或文件预览。

学校／教育局：数据填报／数据采集 → 教师任务历史。可筛选授权教师任务并查看修改、逐条审核、批量审核及当时正文／材料，管理端只读。教师：干预反馈 → 学生个案 → 调整方案；学校及教育局学生个案可查看方案修改历史。仅已制定／跟踪中可调整，原因必填、前后内容留存，待复核／待结案／已结案禁止教师改写。

新增接口：`/api/v1/submissions/{id}/attachments` GET/POST、`/{attachmentId}` DELETE（expectedVersion）、`/{attachmentId}/download` GET；`/api/v1/management-task-history`与`/options` GET；`/api/v1/cases/{id}/plan` PATCH（owner/dueDate/plan/reason/expectedVersion/requestId）、`/plan-history?page=` GET。文件修改共享Submission版本，方案调整共享个案版本；409保留草稿并要求核对。详情规则见[学生任务](docs/product-design/student-tasks.md)、[教师任务](docs/product-design/teacher-tasks.md)、[数据采集](docs/product-design/data-collection.md)、[教师干预](docs/product-design/teacher-intervention.md)。

迁移`u16d9cba421e`新增submission_attachments与case_plan_edit_events；执行`docker compose up -d --build api`自动升级。二进制使用MySQL MEDIUMBLOB，沿用数据库备份，无额外挂载。前端固定5173、API8000。专项：`docker compose exec -T api pytest -q tests/test_workflow_extensions.py`；`E2E_URL=http://localhost:5173 node qa/workflow-extensions.mjs`。完整E2E现为34组。实际构建、前端35项、后端226项及新增浏览器专项13条通过；34组E2E分段覆盖通过，完整连续命令曾因既有页面等待超时退出，不记作单次全绿。详见[本轮验收清单](docs/product-design/evidence/workflow-extensions/acceptance.json)与[分段覆盖清单](docs/product-design/evidence/workflow-extensions/e2e-coverage.json)。

调测稳定性：Vite监听排除`docs/product-design/evidence/**`，防止验收时保存HTML报告触发业务页面自动刷新；仍使用5173和strictPort，不更换端口。


## 2026年秋季演示数据与验收隔离

当前本地数据库已整理为虚构的两所高中、4个班、96名学生、3个波次、2项采集、3项学生任务、2项教师事务、3个支持案例。原四个演示账号仍可用；第二校管理／教师账号为 `school_zhixing_demo`、`teacher_zhixing_demo`，密码与原演示账号相同。样本仅供功能体验，不代表实际机构、真实成绩或心理诊断；试用EDU指标没有自动发布。

此整理不是启动迁移：`seed_demo`仍为隔离测试所用的旧空库种子；常规启动不会覆盖已整理库或后续人工修改。新建演示副本时先在空库运行原种子，再按 `app.curate_demo --help` 检查清理计划，显式应用；不要在正式库或未知业务库运行。

```bash
docker compose exec -T api python -m app.curate_demo --manifest /tmp/demo-plan.json
docker compose cp api:/tmp/demo-plan.json backups/demo-plan.json
# 完整备份并检查清单后，将 FINGERPRINT 替换为该清单中的 fingerprint；各备份文件名必须唯一。
docker compose exec -e DEMO_SEED=true -T api python -m app.curate_demo --apply --expected-plan FINGERPRINT --archive /tmp/demo-archived-records.json --manifest /tmp/demo-result.json
docker compose cp api:/tmp/demo-archived-records.json backups/demo-archived-records.json
docker compose cp api:/tmp/demo-result.json backups/demo-result.json
```

本次完整原库备份位于 `backups/before-demo-curation-20261029.sql`，已实际恢复到独立MySQL归档库 `edumetrics_archive_20261029` 并核对原记录数量；逐行归档和执行清单也在 `backups/`。备份目录已忽略提交，包含账号等敏感数据的文件权限为600。恢复时先恢复到独立库核对，再选择需要的记录恢复；不得直接覆盖当前演示库。已安装标记会阻止重复应用覆盖后续编辑。

演示库页面验收（前端仅5173、后端8000；独立桌面浏览器上下文）：

```bash
E2E_URL=http://localhost:5173 npm run test:demo
E2E_URL=http://localhost:5173 node qa/demo-details.mjs
docker compose exec -T api python < qa/audit_demo_data.py
```

这些检查不创建测试学校／学生／业务任务；登录会生成短期验证记录，打开会话可能更新已读状态。旧 `npm run test:e2e` 以及4个会直接改动公共演示身份的旧脚本增加前置保护，检测到整理标记即退出，不提供强制绕过。完整写入式验收应在独立可丢弃数据库执行：停止演示服务、为测试Compose环境配置独立数据库和存储，再按迁移、旧空库种子、`E2E_URL=http://localhost:5173 npm run test:e2e` 顺序运行；完成后恢复演示环境。仍不得另开5174等前端端口。本轮没有把旧套件报告为全量通过。

设计及本次真实执行证据见[产品设计数据基线](docs/product-design/README.md#演示数据一致性整治2026-10-29)。

指标版本发布校验提示：`POST /api/v1/indicator-versions/preview` 及确认发布仍以HTTP422、字符串 `detail` 返回关联未启用错误；现在逐行列出指标及关联配置的名称、编码、类型和当前状态，前端按换行显示并提示管理入口。更新后端沿用 `docker compose up -d --build api`，前端保持5173。详见[指标体系设计](docs/product-design/indicator-system.md#关联错误精确定位优化2026-11-02)。
