# 指标体系的学术依据与适用边界

核对日期：2026-10-27。状态：**文献检索与对应关系整理已完成；指标细化、工具选用和计分调整建议待确认**。本文是[指标体系设计](../indicator-system.md)的参考资料，不替代已确认的产品基线，也不构成现有量表已通过信效度验证的声明。

2026-10-28更新：用户已要求把当前数据改得更真实，系统已按[目录整治基线](../indicator-system.md#指标目录内容整治2026-10-28)建立六主题、十二维度、十八指标、六个记录工具的试用目录，旧E2EI配置已软归档。当前条目为分学科学业表现、学习过程／行为观察与背景记录，不再采用下文八项原型名称作为正式配置。本文保留原始研究对象与检索记录；构念参考、试用记录规则与已验证测量工具仍须区分，新目录也未完成信效度或综合赋权验证。

## 1. 本次对应的项目内容

研究对象是原设计／原型中的八项示例指标与六类主题，以及已实现的指标分类、版本和计分机制：

- 八项指标：[src/data/mock.ts](../../../src/data/mock.ts) 的 `indicators`；六主题和四个工具名称：[src/pages/Indicators.tsx](../../../src/pages/Indicators.tsx)。
- 真实页面已使用动态配置：[src/pages/IndicatorManagement.tsx](../../../src/pages/IndicatorManagement.tsx)；真实计分：[backend/app/indicator_results.py](../../../backend/app/indicator_results.py)。
- 2026-10-27 对本地数据库进行了只读核对：`indicator_configs` 共322条，其中46主题、46维度、184指标、46工具；全部编码以 `E2EI` 开头，与验收脚本夹具对应，未发现非E2E的正式目录。因此，下文不能被表述为“当前数据库已经配置并验证了这些正式量表”。
- 原型六主题为学业能力、社会情感、身心健康、社会责任、学习动力、发展背景。旧成绩中的“思想品德、学业能力、实践创新、身心健康、人文素养、社会责任”是另一套六维字段，不能混称同一指标体系。

结论：现有方向可以找到教育学、心理学和测量学依据；这些依据分别支持构念选择、候选测量方式或结果解释，不能直接验证项目自编题项、适用学段、阈值与加权总分。

## 2. 八项指标逐项对应

下表中的文献编号对应第6节。建议均为待确认的研究与产品完善方向，未修改实际配置。

| 原型指标 | 可引用依据 | 能支持的内容 | 建议怎样定义或采集，以及不能推出什么 |
| --- | --- | --- | --- |
| 学业成绩水平 | [R2] PISA 2022测评框架；[R14] 教育与心理测验标准 | 以数学领域为例，将知识内容、推理／问题解决与应用情境纳入能力框架；说明分数解释必须对应具体用途。 | 若实际输入是校内考试成绩，应明确学科、试卷、课程范围与考试时间；若声称测量“能力”，需有题目／任务证据。PISA主要面向15岁学生，不能直接套用于小学到高中；不同试卷原分转成0–100也不自动可比。 |
| 学习兴趣 | [R3] Hidi与Renninger的兴趣发展四阶段模型 | 区分被情境触发的兴趣、维持的兴趣，以及逐渐发展的个体兴趣。 | 可区分学科兴趣、持续投入意愿与主动探索；单次“喜欢学习”回答不足以代表稳定兴趣。理论文章没有给出本项目量表、常模或分档线。 |
| 自主学习能力 | [R5] Zimmerman；[R6] Panadero | 自我调节学习包括计划与目标、执行与监控、自我反思，并涉及动机、策略和行为。 | 可结合学习计划、策略调整、反思记录与问卷；自主学习不等于独自学习，完成率不能单独代表能力。需要分学段设计和验证，不能由理论模型直接得到统一总分。 |
| 心理健康水平 | [R7] Goodman的SDQ；[R8] 中国样本验证；[R11] OECD社会情感研究 | 支持考察情绪与行为困难、同伴关系、亲社会行为，以及另行考察主观幸福感。 | SDQ是候选筛查工具，不能当成项目已有工具，也不能代替临床诊断或覆盖全部积极心理健康。中国验证证据并非全部理想，具体版本、评分者和年龄均需核对。 |
| 情绪管理能力 | [R9] 儿童青少年情绪调节问卷ERQ–CA；[R11] OECD | 可考察认知重评、表达抑制等策略，以及情绪控制等相关构念。 | ERQ–CA原验证年龄为10–18岁，不能直接覆盖小学低年级；两个策略分量表不宜直接当作一条“好—坏”能力轴。“很少表达情绪”不能直接判为管理能力强。 |
| 行为规范表现 | [R7] SDQ；[R11] OECD；[P1] 国内评价政策 | 支持观察具体行为困难、亲社会行为、自我控制与责任感。 | 应说明观察情境、时间窗和评分者，采用具体行为描述。纪律扣分、人格、道德水平并非同一构念；SDQ也不能作为整体思想品德评价。 |
| 集体合作意识 | [R10] SEL干预元分析；[R11] OECD合作技能框架 | 社会情感技能具有教育改进价值；合作可从同理心、信任及关系互动入手定义。 | 可考虑合作任务中的倾听、协商、分工与互助证据，但这些任务与评分规则仍需自行验证。服从集体、活动次数不能直接替代合作质量；已有干预研究不证明本平台上线即有同样效果。 |
| 身心健康状况 | [R12] WHO身体活动与久坐指南；[R11] OECD健康与幸福感研究 | 将身体活动、健康行为与心理状态作为不同但相关的内容考察。 | 建议明确身体健康、健康行为和心理状态的边界，避免与“心理健康水平”重复计分。WHO指南可支持健康行为内容选择，不提供本项目“身心健康总分”的计分依据。 |

## 3. 六类主题与整体结构

| 当前主题／结构 | 依据与解释 | 本项目适用边界 |
| --- | --- | --- |
| 整体学生发展框架 | [R1] 中国学生发展核心素养提出文化基础、自主发展、社会参与三个方面；[P1] 将学生发展评价扩展到品德、学业、身心、审美、劳动与社会实践。 | 支持多维评价方向；原型的六主题名称并非官方“六大素养”的原样复制，不能宣称完全采用该官方体系。审美、劳动、实践创新等是否增设独立主题，仍属待确认范围。 |
| 学业能力 | [R2]；另以[R14]约束分数解释。 | 学科考试成绩与情境中的能力表现应分别说明。 |
| 学习动力 | [R3]、[R4]、[R5]、[R6]。 | 区分兴趣、动机类型、价值认同和自我调节策略；自我调节能力不只是动力强弱。 |
| 社会情感 | [R9]、[R10]、[R11]。 | 情绪调节、合作等可归入此主题；心理困难与社会情感技能相关但不等同。 |
| 身心健康 | [R7]、[R8]、[R11]、[R12]。 | 身体状态、健康行为、心理困难和积极幸福感不能用含糊的同一个指标互相替代。 |
| 社会责任 | [R1]、[P1]提供教育目标依据，[R7]、[R11]支持其中亲社会行为、责任感等较窄构念。 | 这些心理学文献不足以覆盖国家认同、公民责任等全部内容；应另外说明表现任务与评价标准。 |
| 发展背景 | [R13] SES与学业成就元分析。 | 家庭社会经济条件等可帮助解释群体差异；背景不是学生能力或道德分。控制背景不自动产生“公平排名”或因果结论，国外研究结果也不能原样作为本地模型参数。 |
| 核心／诊断／背景三类 | 直接项目来源是用户PPT第8页；[R13]、[R14]提供背景解释和用途界定方面的支持。 | 这是项目采用的组织方式，不是上述论文共同提出的一套固定分类。学习兴趣等变量在不同研究中可作结果或解释因素，归类取决于研究用途。 |

## 4. 工具名称和计分目前能获得多少支撑

原型列出“中小学生学习动机量表（28题）”“中学生心理健康量表（MHT，60题）”“学生社会适应性评估量表（32题）”“学生综合素质评价量表（24题）”。仓库未给出这些条目的作者、出版物、明确版本、题项和正式手册。**仅凭名称与题数，不能把查到的同类研究写成这些工具的原始出处。**尤其MHT应先确认完整名称、作者、版本及实际题本，本文没有将它等同于SDQ，也没有核实该60题配置属于正式版本。

建议为拟正式采用的工具补齐：原始来源及DOI／出版信息、中文版本与改编来源、适用年龄和评分者、分量表及反向题规则、缺失处理、常模／阈值来源、使用授权和本地区测量证据。此为待确认的数据维护建议，尚未新增产品字段或自动审核规则。

现有真实算法将数值按配置上下界正向／反向换算至0–100，核心指标加权形成主题分，再按主题权重形成综合分；诊断单列、背景不计分，缺核心时相应总分为空。相关文献的作用如下：

- [R14]要求围绕具体分数用途提供效度证据，并明确适用人群。配置版本冻结支持追溯，但不能单独证明跨年级、跨波次或跨群体的测量等值。
- [R15]讨论标准化、赋权、聚合和敏感性分析，可作为审查当前计算方法的依据；它不是现有权重的认证。线性加权允许一个维度的高分补偿另一个维度的低分，是否接受这种补偿应结合教育目标明确。
- 项目中的“标准分”是上下界线性换算值，不自动成为常模分、百分位或经心理测量校准的量尺。不能仅因为李克特选项编码为数字就认定等距。
- 本轮没有找到直接确定当前权重、上下界、分档阈值、采集频率或“缺任一核心不出总分”规则的文献证据；这些仍是产品配置／处理规则。引用论文不能替代针对这些选择的论证。

## 5. 可用于方案的表述与后续补证

建议表述（待确认）：

> 本指标体系在学生发展目标上参考中国学生发展核心素养框架，在学习兴趣、学习动力、自我调节学习与社会情感技能等方面参考相关理论和实证研究，并结合身体健康及发展背景信息开展多维观察。各指标的工具版本、适用人群与分数解释需有相应测量证据；当前配置加权结果不等同于已经验证的学生整体发展量尺。

正式采用前优先完成三件事：先明确每项指标究竟测什么及用于何种决定；再选择可识别的正式工具或为自编工具开展适龄、本土化验证；最后论证是否需要总分及其权重、可比范围和缺失处理。研究引用、候选工具、已完成本地验证三种状态应分别记录。

本轮实际完成：核对原型与运行代码、只读核对本地配置库、检索并阅读下列原始论文记录／摘要、可访问全文和机构原文；保存指标对应关系及适用边界。没有实施问卷、本地信效度检验、计分调整或页面改造；因仅增加文献资料，未运行业务测试。PPT中的SGP个别引文、AI素养与数字世界学习框架不在本轮八项指标的核验范围。

## 6. 参考文献与核验记录

以下以论文／学术综述、研究框架、测量标准和政策文件分清性质。DOI用于稳定定位；可访问原文链接供复核。本轮“全文”指已读取相关正文段落，不代表逐页通读。

### R1 国内总体框架

核心素养研究课题组.（2016）. 中国学生发展核心素养. **中国教育学刊**, (10), 1–3. [期刊记录](https://www.jcse.com.cn/CN/Y2016/V0/I10/1)。

性质：国内教育目标与构念框架。期刊作者、期次和页码由出版方检索记录核对，文章页正文访问超时；框架内容已通过[北师大／教育部基础教育质量监测中心2016年第7期简报](https://cicabeq.bnu.edu.cn/docs/2021-11/7b0e4a626a654b228e59b7c61831155c.pdf)中“总体框架正式发布”原文核对（PDF第10页起）。它并不是本项目六主题的信效度报告。

### R2 学业测评框架

OECD. (2023). **PISA 2022 Assessment and Analytical Framework**. OECD Publishing. [DOI: 10.1787/dfe0bf9c-en](https://doi.org/10.1787/dfe0bf9c-en)；[数学测评框架正文](https://www.oecd.org/en/publications/pisa-2022-assessment-and-analytical-framework_dfe0bf9c-en/full-report/component-3.html)。

性质／核验：国际测评框架；已读官方出版页及数学框架相关正文。重点用于说明能力领域与任务证据；主要面向15岁学生。

### R3 学习兴趣

Hidi, S., & Renninger, K. A. (2006). The four-phase model of interest development. **Educational Psychologist, 41**(2), 111–127. [DOI: 10.1207/s15326985ep4102_4](https://doi.org/10.1207/s15326985ep4102_4)；[作者所在高校成果记录](https://works.swarthmore.edu/fac-education/12/)。

性质／核验：理论模型；已读作者高校摘要及书目信息，未成功获取全文。支持区分兴趣的发展状态，不是通用于各年龄的量表手册。

### R4 学习动力

Ryan, R. M., & Deci, E. L. (2000). Intrinsic and extrinsic motivations: Classic definitions and new directions. **Contemporary Educational Psychology, 25**(1), 54–67. [DOI: 10.1006/ceps.1999.1020](https://doi.org/10.1006/ceps.1999.1020)；[研究团队提供的全文](https://www.selfdeterminationtheory.org/SDT/documents/2000_RyanDeci_IntExtDefs.pdf)。

性质／核验：理论综述；已读全文相关段落。区分动机类型和自主程度，不能把所有外在动机都判为低质量动机，也不能直接给出本地常模。

### R5 自我调节学习

Zimmerman, B. J. (2002). Becoming a self-regulated learner: An overview. **Theory Into Practice, 41**(2), 64–70. [DOI: 10.1207/s15430421tip4102_2](https://doi.org/10.1207/s15430421tip4102_2)；[大学托管原文](https://eipd.dcs.wisc.edu/non-credit/LAAS-nonDEPD/LMOWS/LMOWS_6500_Leadership/hypothesis%20readings/M4/Becoming%20a%20Self-Regulated%20Learner.pdf)。

性质／核验：理论综述；已读7页原文，页码依原刊64–70。用于计划、监控和反思等过程设计；不规定本项目题目或权重。

### R6 自我调节学习模型综述

Panadero, E. (2017). A review of self-regulated learning: Six models and four directions for research. **Frontiers in Psychology, 8**, Article 422. [DOI／出版方全文: 10.3389/fpsyg.2017.00422](https://www.frontiersin.org/journals/psychology/articles/10.3389/fpsyg.2017.00422/full)。

性质／核验：综述；已读出版方全文相关段落。支持同时考察认知、元认知、动机、情绪与行为，并注意发展阶段差异。

### R7 儿童情绪与行为筛查

Goodman, R. (1997). The Strengths and Difficulties Questionnaire: A research note. **Journal of Child Psychology and Psychiatry, 38**(5), 581–586. [DOI: 10.1111/j.1469-7610.1997.tb01545.x](https://doi.org/10.1111/j.1469-7610.1997.tb01545.x)；[工具官网原论文摘要](https://sdqinfo.org/py/sdqinfo/GetAbstract.py?id=Goodman1997&n=1)。

性质／核验：工具初步研究；已读官网摘要与期刊书目。支持同时关注优势和困难；不构成临床诊断，也不能替代积极心理健康的全部测量。

### R8 SDQ中国样本验证

Du, Y., Kou, J., & Coghill, D. (2008). The validity, reliability and normative scores of the parent, teacher and self report versions of the Strengths and Difficulties Questionnaire in China. **Child and Adolescent Psychiatry and Mental Health, 2**, Article 8. [DOI／出版方全文: 10.1186/1753-2000-2-8](https://link.springer.com/article/10.1186/1753-2000-2-8)。

性质／核验：上海样本测量验证；已读开放全文相关段落。家长／教师评价覆盖3–17岁，自评11–17岁。结果存在结构效度及部分分量表可靠性限制，尤其同伴问题和青少年自评；不能将其描述为全面验证，更不能直接用作全国现行常模。

### R9 青少年情绪调节

Gullone, E., & Taffe, J. (2012). The Emotion Regulation Questionnaire for Children and Adolescents (ERQ–CA): A psychometric evaluation. **Psychological Assessment, 24**(2), 409–417. [DOI: 10.1037/a0025777](https://doi.org/10.1037/a0025777)；[作者机构论文页](https://research.monash.edu/en/publications/the-emotion-regulation-questionnaire-for-children-and-adolescents/)。

性质／核验：测量验证；已读作者机构摘要及书目，未读全文。研究年龄10–18岁；中文版本和小学低年级适配须另证。

### R10 社会情感学习的教育价值

Durlak, J. A., Weissberg, R. P., Dymnicki, A. B., Taylor, R. D., & Schellinger, K. B. (2011). The impact of enhancing students’ social and emotional learning: A meta-analysis of school-based universal interventions. **Child Development, 82**(1), 405–432. [DOI: 10.1111/j.1467-8624.2010.01564.x](https://doi.org/10.1111/j.1467-8624.2010.01564.x)；[PubMed原论文摘要](https://pubmed.ncbi.nlm.nih.gov/21291449/)。

性质／核验：干预元分析；已读摘要及完整书目。覆盖幼儿园至高中学校SEL项目，支持社会情感技能的教育价值；不能推导本平台的具体干预效果或自编工具效度。

### R11 社会情感技能与健康

OECD. (2024). **Social and Emotional Skills for Better Lives: Findings from the OECD Survey on Social and Emotional Skills 2023**. OECD Publishing. [DOI: 10.1787/35ca7b7c-en](https://doi.org/10.1787/35ca7b7c-en)；[官方报告](https://www.oecd.org/en/publications/social-and-emotional-skills-for-better-lives_35ca7b7c-en.html)；[健康与幸福感章节](https://www.oecd.org/en/publications/social-and-emotional-skills-for-better-lives_35ca7b7c-en/full-report/well-being-and-health_3a5e7d46.html)。

性质／核验：国际调查研究；已读执行摘要和相关章节。涉及10岁和15岁学生，2023年10岁测量可选，报告默认结果为15岁。合作包含同理心和信任；调查关联不等于因果，也不证明平台量表跨年龄等值。

### R12 身体活动与健康行为

World Health Organization. (2020). **WHO guidelines on physical activity and sedentary behaviour**. Geneva: WHO. ISBN 978-92-4-001512-8. [WHO官方出版页](https://www.who.int/publications/i/item/9789240015128)。

性质／核验：基于证据的公共卫生指南；已读官方概述，未依赖未读取的具体推荐阈值。支持身体活动及久坐行为的内容选择，不是心理量表或综合健康分数手册。

### R13 发展背景与公平解释

Sirin, S. R. (2005). Socioeconomic status and academic achievement: A meta-analytic review of research. **Review of Educational Research, 75**(3), 417–453. [DOI: 10.3102/00346543075003417](https://doi.org/10.3102/00346543075003417)；[原刊全文副本](https://npr.brightspotcdn.com/d1/1a/7edd26524167a2b7bae8b8541aff/sirin2005-meta-analysis.pdf)。

性质／核验：元分析；出版方检索记录核对书目，已读取原刊PDF摘要及相关正文。显示SES与学业表现有关，且关联受测量与群体特征影响；相关性不等于因果，不能直接用于中国本地模型参数。

### R14 分数解释与测量质量

American Educational Research Association, American Psychological Association, & National Council on Measurement in Education. (2014). **Standards for Educational and Psychological Testing**. Washington, DC: AERA. [官方开放全文](https://www.testingstandards.net/uploads/7/6/6/4/76643089/9780935302356.pdf)。

性质／核验：专业测量标准；已读效度、公平相关条款，重点为1.0–1.4、1.13及3.0等。用于界定分数用途、人群和所需证据；不能把发布快照或技术测试通过写成心理测量验证通过。

### R15 综合指标构建

OECD/European Union/EC-JRC. (2008). **Handbook on Constructing Composite Indicators: Methodology and User Guide**. OECD Publishing. [DOI: 10.1787/9789264043466-en](https://doi.org/10.1787/9789264043466-en)；[官方全文](https://www.oecd.org/content/dam/oecd/en/publications/reports/2008/08/handbook-on-constructing-composite-indicators-methodology-and-user-guide_g1gh9301/9789264043466-en.pdf)。

性质／核验：综合指标方法指南；已读赋权、聚合与稳健性相关段落，尤其1.6–1.7节。原书以政策综合指标为背景，可借鉴审查步骤；不能直接认证学生个体测评的合理性。

### P1 国内政策依据（与学术研究分列）

教育部等六部门.（2021）. **关于印发《义务教育质量评价指南》的通知**，教基〔2021〕3号，2021年3月1日。[教育部发布页](https://www.moe.gov.cn/srcsite/A06/s3321/202103/t20210317_520238.html)；[广州市教育局转载原文](https://jyj.gz.gov.cn/yw2/jydd/content/post_7145150.html)。

性质／核验：政策文件。教育部页面本次读取超时，已读广州市教育局标注来源为教育部网站的原文；支持多维、过程与发展性评价方向，不是现有指标权重或量表效度的实证证明。适用范围为义务教育，不能未经说明外推为高中专门评价标准。
