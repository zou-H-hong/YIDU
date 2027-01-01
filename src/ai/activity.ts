import {create} from 'zustand';
import {useLibrary} from '../storage/useAutosave';
import {newId} from '../utils/id';
import type {Purpose,Service} from './services';

type Task='画布提问'|'侧栏提问'|'沿线生成'|'AI 连线'|'材料索引'|'对话测试'|'向量测试'|'联想';
type Result='完成'|'失败'|'已停止';
type Calls={service:string;model:string;count:number;reported?:string};
export type Activity={
  id:string; task:Task; started:number; elapsed?:number; result?:Result;
  stage:string; sources?:number; passages?:number; search?:string; written?:number;
  chat?:Calls; embedding?:Calls;
};
type Entry={canvas:string;activity:Activity};
export const useActivities=create<{entries:Entry[]}>(()=>({entries:[]}));

// 仅保留操作元数据。成功的回答另存一份快照，随对应的画布块一起恢复。
export function startActivity(task:Task,stage:string){
  const canvas=useLibrary.getState().active;
  let row:Activity={task,stage,id:newId(),started:Date.now()};
  function update(fields:Partial<Activity>){
    if(row.result)return row;
    row={...row,...fields};
    useActivities.setState(({entries})=>{
      const next=entries.filter(e=>e.activity.id!==row.id);
      next.unshift({canvas,activity:row});
      return {entries:next.filter((e,i)=>i<30||!e.activity.result)};
    });
    return row;
  }
  update({});
  return {
    update,
    get current(){return row},
    sent(role:Purpose,s:Service){
      const model=role==='chat'?s.chatModel:s.embedModel;
      update({[role]:{service:s.name,model:model.trim(),count:(row[role]?.count??0)+1}});
    },
    response(role:Purpose,model:unknown){
      const call=row[role];
      if(call&&typeof model==='string'&&model!==call.model&&/^[\w./:@+-]{1,160}$/.test(model))
        update({[role]:{...call,reported:model}});
    },
    finish(result:Result){
      return update({result,elapsed:Math.max(0,Date.now()-row.started)});
    },
  };
}
export type Tracker=ReturnType<typeof startActivity>;
