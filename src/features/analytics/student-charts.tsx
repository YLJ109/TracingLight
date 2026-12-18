import { Label as UiLabel, useUiText } from '@/i18n/locale';
import { AlertTriangle, BookOpen, Brain, PieChart, Target } from 'lucide-react';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { htmlToPlainText } from '@/lib/rich-text';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Chart } from '@/components/chart';
import { QUESTION_TYPE_LABELS,ERROR_TYPE_LABELS } from '@/lib/labels';

export interface StudentDetail {
  student:{id:number;real_name:string;username:string;className:string;student_level:string|null};
  avgScore:number;masteredErrors:number;pendingErrors:number;
  radarData:Record<string,number>;
  assignmentHistory:{id:number;assignmentTitle:string;score:number;fullScore:number;status:string}[];
  knowledgeMastery:{name:string;mastery:number;courseName:string}[];
  errorAnalysis:{
    errorTypeDistribution:{type:string;count:number}[];
    recentErrors:{id:number;questionType:string;courseName:string;questionContent:string;wrongAnswer:string}[];
  };
}

const empty=<p className="py-12 text-center text-sm text-muted-foreground"><UiLabel>暂无相关记录</UiLabel></p>;
const axis={type:'value' as const,min:0,max:100,axisLabel:{formatter:'{value}%'}};
const colors=['#08786f','#5274bb','#bc791b','#be5066','#967bc1'];
export function StudentCharts({data}:{data:StudentDetail}){
  const uiText=useUiText();
  const {errorAnalysis,assignmentHistory,knowledgeMastery:topics}=data;
  const assignments=assignmentHistory.filter(a=>a.fullScore>0);
  const causes=errorAnalysis.errorTypeDistribution;
  const dims=['knowledgeAccuracy','logicCompleteness','expressionClarity','expansionAbility','completionRate','errorResolutionRate'];
  return (<Tabs defaultValue="radar" className="gap-4">
    <TabsList className="grid h-auto w-full grid-cols-4 sm:inline-flex sm:w-fit [&_button]:h-9 [&_button]:px-1 [&_button]:text-xs sm:[&_button]:px-4 sm:[&_button]:text-sm">
      <TabsTrigger value="radar" aria-label={uiText("六维能力雷达")}><UiLabel>能力雷达</UiLabel></TabsTrigger>
          <TabsTrigger value="assignments"><UiLabel>作业历史</UiLabel></TabsTrigger>
          <TabsTrigger value="knowledge"><UiLabel>知识掌握</UiLabel></TabsTrigger>
          <TabsTrigger value="errors"><UiLabel>错题分析</UiLabel></TabsTrigger>
        </TabsList>

        {/* Tab 1: 六维能力雷达图 */}
        <TabsContent value="radar">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Target className="w-4 h-4" />
                <UiLabel>六维能力雷达图</UiLabel>
              </CardTitle>
              <CardDescription>
                <UiLabel>知识准确性 · 逻辑完整性 · 表达条理性 · 拓展能力 · 作业完成率 · 错题解决率</UiLabel>
              </CardDescription>
            </CardHeader>
            <CardContent>

        <Chart id="student-radar-chart" className="h-80" label={uiText("六维能力雷达")} option={{
          color:colors,tooltip:{renderMode:'richText'},radar:{radius:'58%',center:['50%','50%'],
          indicator: [
            { name: uiText("知识准确性"), max: 100 },
            { name: uiText("逻辑完整性"), max: 100 },
            { name: uiText("表达条理性"), max: 100 },
            { name: uiText("拓展能力"), max: 100 },
            { name: uiText("作业完成率"), max: 100 },
            { name: uiText("错题解决率"), max: 100 },
          ],

          },media:[{query:{maxWidth:440},option:{radar:{radius:'42%'}}}],
          series:[{type:'radar',areaStyle:{opacity:0.14},data:[{name:data.student.real_name,value:dims.map(k=>data.radarData[k])}]}],
        }}/>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 2: 作业历史 */}
        <TabsContent value="assignments">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <BookOpen className="w-4 h-4" />
                <UiLabel>作业历史成绩</UiLabel>
              </CardTitle>
            </CardHeader>
            <CardContent>

        {!assignments.length?empty:<Chart id="assignment-bar-chart" label={uiText("作业得分率")} className="h-72" option={{
          color:colors,tooltip:{trigger:'axis',renderMode:'richText'},grid:{left:52,right:16,top:12,bottom:92},
          xAxis:{type:'category',data:assignments.map(a=>a.assignmentTitle),axisLabel:{width:86,overflow:'truncate',rotate:30}},
          yAxis:axis,series:[{type:'bar',barMaxWidth:40,data:assignments.map(a=>Math.round(a.score/a.fullScore*1000)/10)}],
          dataZoom:assignments.length>6?[{type:'slider',bottom:4,height:16,startValue:0,endValue:5,showDetail:false}]:[],
        }}/>}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 3: 知识掌握 */}
        <TabsContent value="knowledge">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Brain className="w-4 h-4" />
                <UiLabel>知识点掌握度</UiLabel>
              </CardTitle>
            </CardHeader>
            <CardContent>

        {!topics.length?empty:<Chart id="kp-bar-chart" label={uiText("知识点掌握度")} className="h-80" option={{
          color:colors,tooltip:{trigger:'axis',renderMode:'richText'},grid:{left:108,right:42,top:10,bottom:32},
          yAxis:{type:'category',inverse:true,data:topics.map(k=>k.name),axisLabel:{width:96,overflow:'truncate'}},
          xAxis:axis,series:[{type:'bar',barMaxWidth:18,data:topics.map(k=>k.mastery)}],
          dataZoom:topics.length>9?[{type:'slider',yAxisIndex:0,width:16,right:0,startValue:0,endValue:8,showDetail:false}]:[],
        }}/>}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 4: 错题分析 */}
        <TabsContent value="errors">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <PieChart className="w-4 h-4" />
                  <UiLabel>错题类型分布</UiLabel>
                </CardTitle>
              </CardHeader>
              <CardContent>

        {!causes.length?empty:<Chart id="error-pie-chart" label={uiText("错题类型分布")} className="h-64" option={{
          color:colors,tooltip:{trigger:'item',renderMode:'richText'},legend:{type:'scroll',bottom:0},
          series:[{type:'pie',center:['50%','44%'],radius:['38%','68%'],label:{show:false},
            data:causes.map(e=>({name:uiText(ERROR_TYPE_LABELS[e.type]||e.type),value:e.count}))}],
        }}/>}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4" />
                  <UiLabel>待复习错题</UiLabel>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-3 max-h-64 overflow-y-auto">
                  {(errorAnalysis?.recentErrors || []).map(err => (
                    <div key={err.id} className="p-3 bg-muted/50 rounded-lg">
                      <div className="flex items-center justify-between mb-1">
                        <Badge variant="outline" className="text-xs">
                          <UiLabel>{QUESTION_TYPE_LABELS[err.questionType] || "其他题型"}</UiLabel>
                        </Badge>
                        <span className="text-xs text-muted-foreground">
                          {err.courseName || ""}
                        </span>
                      </div>
                      <p className="text-sm line-clamp-2"><UiLabel>{htmlToPlainText(err.questionContent || "题目内容未知")}</UiLabel></p>
                      <p className="text-xs text-red-600 mt-1 whitespace-pre-wrap break-words font-mono">
                        <UiLabel>错误答案：</UiLabel><UiLabel>{htmlToPlainText(err.wrongAnswer || "未知")}</UiLabel>
                      </p>
                    </div>
                  ))}
                  {(!errorAnalysis?.recentErrors || errorAnalysis.recentErrors.length === 0) && (
                    <p className="text-sm text-muted-foreground text-center py-8"><UiLabel>暂无待复习错题</UiLabel></p>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
  );
}
