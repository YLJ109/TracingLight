import test from 'node:test';
import assert from 'node:assert/strict';
import { mapLayout, type MapItem } from '../src/features/learning/map-layout';

function fixture(counts: number[]): MapItem {
  return {id:'root',name:'课程',children: counts.map((count,index)=>({
    id:String(index), name:'章节'.repeat(30), ordinal:index+1,
    children:Array.from({length:count},(_,j)=>({id:index+'-'+j,name:'知识点'+j})),
  }))};
}

test('学生脉络按可用宽度排布，长短章节不重叠且横向不裁切',()=>{
  for (const counts of [[2,2,2,2,1,1],[0],[1,6,0,2,3],[12,9,7,3]]) {
    for (const width of [288,366,680,720,996,1116,1640]) {
      const {nodes,dx,dy,scale,stacked}=mapLayout(fixture(counts),width,476);
      assert.equal(nodes.length,1+counts.length+counts.reduce((a,b)=>a+b));
      for(const [i,n] of nodes.entries()) {
        assert.ok(dx+(n.x-n.w/2)*scale>=0 && dx+(n.x+n.w/2)*scale<=width);
        assert.ok(dy+(n.y-n.h/2)*scale>=0);
        if(!stacked)assert.ok(dy+(n.y+n.h/2)*scale<=476);
        for(const m of nodes.slice(i+1)) {
          assert.ok(Math.abs(n.x-m.x)*2>=n.w+m.w || Math.abs(n.y-m.y)*2>=n.h+m.h);
        }
      }
    }
  }
});

test('筛选保留章节编号，折叠不改变其余分支左右位置',()=>{
  const root=fixture([1,2,3,1]);
  root.children![1].ordinal=5;
  const before=mapLayout(root,1100,600).nodes;
  root.children![0].children=[];
  const folded=mapLayout(root,1100,600).nodes;
  assert.equal(folded.find(n=>n.item.id==='1')?.branch,4);
  for (const n of folded) assert.equal(n.x,before.find(m=>m.item.id===n.item.id)?.x);
});

test('教师关系图只有一个邻居时仍以可见范围居中',()=>{
  const {nodes,scale,dx}=mapLayout(fixture([0]),820,450,true);
  const left=dx+(nodes[0].x-nodes[0].w/2)*scale;
  const right=dx+(nodes[1].x+nodes[1].w/2)*scale;
  assert.ok(Math.abs(left+right-820)<0.01);
});
