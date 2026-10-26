import { useState } from "react";
import { Panel, Button, Table, Tabs, Badge, Progress, Actions, More, Icon, Select, serial, status } from "../components/ui";
import { Donut } from "../components/charts";
import type { PageProps } from "./types";
export default function Collection({ rows, onAction }: PageProps) {
  const [view, setView] = useState("按学校");
  return <div className="grid collection-grid"><div className="stack">
        <Panel
          title="采集任务列表"
          accent
          actions={
            <>
              <Button primary icon="Plus" onClick={() => onAction("新建任务")}>
                新建任务
              </Button>
              <Button icon="Send" onClick={() => onAction("发布任务")}>
                发布任务
              </Button>
              <Button icon="Upload" onClick={() => onAction("导入Excel")}>
                导入Excel
              </Button>
              <Button icon="FileText" onClick={() => onAction("查看日志")}>
                查看日志
              </Button>
            </>
          }
        >
          <Table
            compact
            columns={[
              serial,
              { key: "name", title: "任务名称", width: "25%" },
              { key: "type", title: "采集类型" },
              { key: "start", title: "开始时间" },
              { key: "end", title: "结束时间" },
              { key: "sample", title: "目标样本" },
              {
                key: "progress",
                title: "完成率",
                render: (r) => <Progress value={Number(r.progress)} />,
              },
              { key: "owner", title: "负责人" },
              status,
              {
                key: "action",
                title: "操作",
                render: (r) => <Actions row={r} onAction={onAction} />,
              },
            ]}
            rows={rows}
          />
        </Panel>
    <Panel title="学校上报进度" accent actions={<><Tabs items={["按学校", "按学段"]} value={view} onChange={setView} small /><Select options={["全部任务", ...rows.map(r=>r.name)]}/><More onClick={()=>onAction("导出Excel")}>导出Excel</More></>}>
      <Table compact columns={[serial,{key:"name",title:view==="按学校"?"学校名称":"学段"},{key:"stage",title:"所属学段"},{key:"sample",title:"应上报样本"},{key:"reported",title:"已上报样本"},{key:"progress",title:"完成率",render:r=><Progress value={Number(r.progress)}/>},{key:"time",title:"上报时间"},status,{key:"action",title:"操作",render:r=><Actions row={r} onAction={onAction} edit={false}/>}]} rows={(view==="按学校" ? ["西湖区第一中学","西湖区第二中学","西湖区实验中学","文三教育集团","学军中学西溪校区"] : ["小学","初中","高中"]).map((name,i)=>({id:`s${i}`,name,stage:i===2||i===3?"初中":"高中",sample:["3,200","3,100","2,800","2,600","3,000"][i],reported:["3,200","3,050","2,640","2,080","3,000"][i],progress:[100,98.4,94.3,80,100][i],time:`2024-11-${20-i} 09:12`,status:i===0||i===4?"已完成":"进行中"}))}/>
    </Panel>
  </div><div className="stack">
    <Panel title="采集工作流程" accent><div className="workflow">{[
      {name:"发布任务",icon:"Send",detail:["配置任务内容","设置采集范围","发布至学校"]},
      {name:"采集填报",icon:"FileText",detail:["学校组织填报","学生/教师/家长","多端上报"]},
      {name:"质检清洗",icon:"ShieldCheck",detail:["自动校验规则","异常数据处理","数据清洗"]},
      {name:"锁定版本",icon:"Lock",detail:["确认数据无误","锁定本期版本","生成正式稿"]},
      {name:"进入分析库",icon:"ChartNoAxesColumn",detail:["数据入库","支持多维分析","生成监测报告"]}
    ].map((s,i)=><div key={s.name}><div className={`flow-icon ${["blue","blue","green","purple","blue"][i]}`}><Icon name={s.icon} size={30}/></div>{i<4&&<Icon name="ArrowRight" size={21} className="flow-arrow"/>}<h3>{s.name}</h3>{s.detail.map(t=><p key={t}>{t}</p>)}<span className="flow-number">0{i+1}</span></div>)}</div></Panel>
    <Panel title="数据质量概览" accent actions={<More onClick={()=>onAction("数据质量详情")}>查看详情</More>}><div className="quality-overview"><Donut/><div>{["数据完整性","逻辑一致性","范围有效性","重复数据","格式规范性"].map((n,i)=><div className="quality-item" key={n}><i style={{background:["#0965ff","#0bc491","#ffa132","#9254ff","#24b5ff"][i]}}/><span>{n}</span><b>{[99.2,98.6,97.8,99.5,98.9][i]}%</b></div>)}</div></div></Panel>
    <Panel title="异常数据问题列表" accent className="red-accent" actions={<More onClick={()=>onAction("异常数据问题")}/>}><Table compact columns={[serial,{key:"type",title:"问题类型"},{key:"name",title:"问题描述"},{key:"count",title:"数量"},status,{key:"action",title:"操作",render:r=><Actions row={r} onAction={onAction} edit={false}/>}]} rows={["范围异常","逻辑不一致","缺失值","重复数据","格式错误"].map((type,i)=>({id:`q${i}`,name:["学生身高值超出合理范围","年级与年龄不匹配","关键字段（如性别、年级）为空","同一学生多条重复记录","身份证号格式不正确"][i],type,count:[342,216,189,98,47][i],status:i===3?"已处理":i===2?"处理中":"待处理"}))}/></Panel>
  </div></div>;
}
