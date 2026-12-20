const {test}=require('node:test');
const assert=require('node:assert/strict');
const {harness}=require('./helpers/roadfe-screen.cjs');
const api=()=>harness().load('src/utils/display-code.ts');
const a='0012abcd-0000-4000-8000-000000000001';
const b='0012abcd-1000-4000-8000-000000000002';
test('G02 shortens only complete UUIDs or server FIELD/REPAIR hex codes',()=>{
 const {displayCode}=api();
 assert.equal(displayCode('FIELD-0012abcdef1234567890123456789012'),'FIELD-0012ABCD');
 assert.equal(displayCode('repair-0012ABCDEF1234567890123456789012'),'REPAIR-0012ABCD');
 assert.equal(displayCode(a,{prefix:'FIELD'}),'FIELD-0012ABCD');
 for(const code of ['REPAIR-01234567890123456789','ABC-123456789012345','Tên dự án dài','Nguyễn Văn A'])assert.equal(displayCode(code),code);
 assert.equal(displayCode(null),'Chưa có mã');assert.equal(displayCode('  ',{empty:'Chưa được cấp mã'}),'Chưa được cấp mã');
});
test('G02 extends collisions case-insensitively, preserves leading zeroes, and never mutates inputs',()=>{
 const {displayCode}=api(),peers=[a.toUpperCase(),b];const before=[...peers];
 const first=displayCode(a,{prefix:'FIELD',peers}),second=displayCode(b,{prefix:'FIELD',peers});
 assert.notEqual(first.toLowerCase(),second.toLowerCase());assert.match(first,/^FIELD-0012ABCD0/);assert.match(second,/^FIELD-0012ABCD1/);
 assert.equal(displayCode(a,{prefix:'FIELD',peers:[a.toUpperCase()]}),'FIELD-0012ABCD');
 assert.notEqual(displayCode('FIELD-'+a.replaceAll('-',''),{peers:['field-0012ABCD']}),'FIELD-0012ABCD');
 assert.deepEqual(peers,before);
});
test('G02 keeps Reporter convention and Operator short labels through the shared collision rule',()=>{
 const h=harness(),report=h.load('src/api/report-display-code.ts'),operator=h.load('src/api/operator-task-view.ts');
 assert.equal(report.reporterReportCode(a),'#HH-0012ABCD');
 assert.notEqual(report.reporterReportCode(a,[a,b]),report.reporterReportCode(b,[a,b]));
 assert.equal(operator.operatorTaskDisplayCode(a),'0012abcd');
 assert.notEqual(operator.operatorTaskDisplayCode(a,null,[a,b]),operator.operatorTaskDisplayCode(b,null,[a,b]));
 assert.equal(operator.operatorTaskDisplayCode('SURVEY-DOAN-123456789'),'SURVEY-DOAN-123456789');
});

const {screen}=require('./helpers/roadfe-screen.cjs');
test('Crew shows stored codes while PM13 remains strict',()=>{
 const {crewTaskDisplayCode,displayCode}=api();
 assert.equal(crewTaskDisplayCode({id:a,wo_code:'46HZQ',rawMode:'MEASURE_ONLY'}),'46HZQ');
 for(const code of ['REPAIR-ffeeddcc000040008000000000000001','FIELD-QA-001','AB123']){
  assert.equal(crewTaskDisplayCode({wo_code:' '+code+' '}),code);
  assert.equal(api().readPm13Code(code),undefined);
 }
 for(const wo_code of [undefined,a,a.replaceAll('-',''),' ', 'x'.repeat(81),'bad\ncode']){
  assert.equal(crewTaskDisplayCode({id:a,wo_code,rawMode:'NORMAL'}),'Nhiệm vụ hiện trường');
 }
 const x='00000000-0000-4000-8000-000000000001', y=x.slice(0,-1)+'2';
 assert.notEqual(displayCode(x,{peers:[x,y]}),displayCode(y,{peers:[x,y]}));
 assert.equal(displayCode(x,{peers:[x,y]}).length,32);
});
test('G02 short label opens full source and copies full value only',()=>{
 let alert,copied;
 const s=screen('src/components/DisplayCodeText.tsx',{exportName:'DisplayCodeText',props:{value:a,label:'FIELD-0012ABCD'},modules:{'react-native':{Text:'Text',Alert:{alert:(...args)=>alert=args},Clipboard:{setString:value=>copied=value}}}});
 s.render();s.nodes()[0].props.onLongPress();
 assert.equal(alert[1],a);alert[2].find(b=>b.text==='Sao chép').onPress();assert.equal(copied,a);
});
test('G02 offline headings are pure presentation of unchanged snapshot references',()=>{
 // Use a separate TS loader with native boundaries; no rendering or storage dispatch.
 const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
 const source=fs.readFileSync('src/components/crew/CrewOfflinePanel.tsx','utf8');
 const ast=ts.createSourceFile('panel.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const code=ast.statements.filter(n=>ts.isFunctionDeclaration(n)&&['snapshotCode','recordHeading'].includes(n.name?.text)).map(n=>n.getText(ast)).join('\n');
 const h=harness(), identity={actor:a,environment:'api',role:'REPAIR_CREW',scope:'s'};
 const headingFn=vm.runInNewContext(ts.transpileModule(code,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+';recordHeading',{
   readPm13Code:api().readPm13Code,displayCode:api().displayCode,
   crewOfflineTaskReference:h.load('src/utils/crew-offline-record-presentation.ts').crewOfflineTaskReference,
 });
 const heading=(row,rows)=>headingFn(row,rows,identity);
 const rows=[a,b].map((id,i)=>({identity,projectId:a,phase:'RECONCILED',proof:{kind:'snapshot'},body:'{}',receipt:{id:a,taskId:id,assignmentId:a,originalActorId:a,deviceRegistrationId:a,snapshot:{id,projectId:a,taskCode:['46HZQ','K7M3P'][i]}}}));
 const before=JSON.stringify(rows);assert.notEqual(heading(rows[0],rows),heading(rows[1],rows));
 const command=taskId=>({identity,projectId:a,path:`/projects/${a}/offline/sync`,proof:{kind:'signed-field-batch',deviceId:a,registrationId:a},body:JSON.stringify({operations:[{kind:'FIELD_SUBMISSION',taskId,snapshotId:a,assignmentId:a,originalActorId:a,sourceDeviceId:a}]})});
 assert.ok(heading(command(a),rows).includes(heading(rows[0],rows)));
 assert.ok(heading(command(b),rows).includes(heading(rows[1],rows)));
 const legacy={...rows[0],receipt:{...rows[0].receipt,snapshot:{...rows[0].receipt.snapshot,taskCode:undefined,displayCode:a}}};
 assert.equal(heading(legacy,[legacy]),'Dữ liệu nhiệm vụ');
 assert.equal(heading(command(a),[legacy]),'Hồ sơ hiện trường');
 assert.equal(heading({...command(b),identity:{...identity,actor:b}},rows),'Hồ sơ hiện trường');assert.equal(JSON.stringify(rows),before);
});
