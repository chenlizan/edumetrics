import fs from 'node:fs/promises';
import path from 'node:path';


import { finalizePresentation } from '/Users/chenlizan/.codex/plugins/cache/openai-primary-runtime/presentations/26.1026.10807/skills/Presentations/container_tools/artifact_tool_utils.mjs';

const root='/Users/chenlizan/Documents/EduMetrics';
const work=path.join(root,'docs/product-design/exports/platform-introduction');
const build=path.join(work,'.build/v2');
const assets=path.join(work,'assets');
const skill='/Users/chenlizan/.codex/plugins/cache/openai-primary-runtime/presentations/26.1026.10807/skills/Presentations';
const font='Arial Unicode MS';
const candidatePath=path.join(build,'candidate.pptx');
const out=await finalizePresentation({explicitTotalSlideCount:13,workspaceDir:work,candidatePath,finalPath:path.join(work,'output','学生发展监测与评价平台_领导汇报_更新版.pptx'),pythonExecutable:'/Users/chenlizan/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3',integrityValidatorPath:path.join(skill,'container_tools/inspect_presentation_package_integrity.py'),layoutValidatorPath:path.join(skill,'container_tools/inspect_presentation_layout_geometry.py'),layoutArgs:['--expected-slide-size-emu','12192000,6858000','--validate-bullet-geometry','--validate-heading-fit','--require-native-table-slide','3'],requiredNativeTableOwnerSlides:[3],requiredNativeChartOwnerSlides:[],fontPolicy:{basis:'design',families:[font]},verifyArtifactToolImport:true,receiptPath:path.join(build,'final-validation.json')});
console.log(JSON.stringify(out));
