from openapi_spec_validator import validate
from openapi_schema_validator import OAS30Validator
from decimal import Decimal
import sys,json,re
from pathlib import Path
import yaml
root=Path(__file__).resolve().parent
def get(n):return (root/n).read_text(encoding='utf-8-sig')
def loady(n):return yaml.safe_load(get(n))
def loadj(n):return json.loads(get(n))
def index(doc):
 z={}
 for p,d in doc['paths'].items():
  for m,o in d.items():
   if m not in {'get','post','put','delete','patch','head','options','trace'}:continue
   k=o['operationId'];assert k not in z,k
   assert o['tags'][0]in [t['name']for t in doc['tags']]
   z[k]=(m,p,o)
 return z
base=loady('REFERENCE/openapi.be-355e70da.yaml')
validate(base);bi=index(base);assert len(bi)==347
print('BE',len(bi),len(base['paths']),len(base['tags']))
allcases=loadj('05-ACCEPTANCE.json');cases={q['id']for q in allcases['scenarios']};assert len(cases)==49
union={};counts=0;contracts={}
for cli,total,num in [('WEB',42,13),('MOBILE',33,19)]:
 doc=loady(cli+'/openapi.yaml');validate(doc);ids=index(doc);contracts[cli[0]]=doc
 flow=loady(cli+'/ui-flow.yaml');tests=loadj(cli+'/test-cases.json')
 assert doc['x-handoff']==flow['contract']==tests['contract']==allcases['contract']=='RG-1214-RC4'
 assert len(ids)==total and set(ids)==set(flow['operationIndex'])
 assert not set(union)&set(ids);union.update(ids)
 screens={s['id']:s for s in flow['screens']};assert len(screens)==len(flow['screens'])==num
 here={q['id']for q in tests['scenarios']};assert here<=cases
 for wf in flow['workflows'].values():assert set(wf)<=set(screens)
 reached=set()
 for role,entry in flow['entrypoints'].items():
  queue=entry[:];seen=set()
  while queue:
   sid=queue.pop()
   if sid in seen:continue
   seen.add(sid);s=screens[sid];assert role in s['roles'],sid
   for e in s['actions']:
    if role in e['roles']:queue.append(e['to'])
  reached.update(seen)
  assert seen=={s['id']for s in screens.values()if role in s['roles']},(cli,role,set(screens)-seen)
 assert reached==set(screens)
 used=set()
 for s in screens.values():
  assert set(s['cases'])<=here
  for e in s['onEnter']+s['actions']:
   if 'to'in e:assert e['to']in screens and set(e['roles'])<=set(screens[e['to']]['roles'])
   if 'operationId'not in e:assert e['kind']=='local';continue
   k=e['operationId'];used.add(k);m,p,o=ids[k]
   assert set(e.get('roles',s['roles']))<=set(o['x-roles'])
   assert s['id']in flow['operationIndex'][k]['screens']
   if e in s['onEnter']:assert m=='get'
 assert used==set(ids)
 count=0
 for k,(m,p,o)in ids.items():
  b=o.get('x-baseline-operationId')
  if b:assert bi[b][:2]==(m,p)
  assert o['x-test-cases'] and set(o['x-test-cases'])=={q['id']for q in tests['scenarios']if k in [e['operationId']for e in q['steps']]}
  assert any(code.startswith('2')for code in o['responses']) and any(code.startswith('4')for code in o['responses'])
  if m=='post':assert 'requestBody'in o
  errors=set()
  for side,r in [('request',o.get('requestBody')),*o['responses'].items()]:
   if not r:continue
   for ct,media in r.get('content',{}).items():
    if not media.get('examples'):continue
    schema=OAS30Validator({'components':doc['components'],'allOf':[media['schema']]})
    for name,v in media['examples'].items():
     schema.validate(v['value']);count+=1
     if ct=='application/problem+json':
      assert v['value']['status']==int(side) and v['value']['code']==name
      errors.add(name)
  assert set(o.get('x-error-codes',[]))==errors
 for case in tests['scenarios']:
  assert case['steps']==[e for e in next(q for q in allcases['scenarios']if q['id']==case['id'])['steps']if e['operationId']in ids]
  for e in case['steps']:
   o=ids[e['operationId']][2]
   for side,name in e.get('exampleRefs',{}).items():
    obj=o['requestBody']if side=='request'else next(v for k,v in o['responses'].items()if k.startswith('2'))
    assert name in obj['content']['application/json']['examples']
 for vec in ['potholeVectors','gpsVectors']:assert tests[vec]==allcases[vec]
 print(cli,len(ids),num,len(here),count);counts+=count
 instructions=get(cli+'/CODEX-START.md')
 for suffix in ['BEGIN','END']:assert instructions.count('<!-- ROADGUARD-RC4-'+cli+':'+suffix+' -->')==1
pairs={(m,p)for k,(m,p,o)in union.items()if not k.startswith('be_')};existing={(m,p)for m,p,o in bi.values()}
assert len(pairs)==72 and len(pairs&existing)==16 and len(pairs-existing)==56
assert set(union)=={s['operationId']for q in allcases['scenarios']for s in q['steps']}
for v in allcases['potholeVectors']:
 r=v['rule'];i=v['input'];vals=[i.get(n+'Mm')for n in ['length','width','depth']];ok=all(x and x>0 for x in vals)
 vol=Decimal(vals[0]*vals[1]*vals[2])/10**9 if ok else None
 assert (format(vol,'.9f')if ok else None)==v['expected']['volumeM3']
 passes=ok and all(x<=r['max'+n+'Mm']for x,n in zip(vals,['Length','Width','Depth'])) and vol<=Decimal(r['maxVolumeM3'])and all(i['checklist'].get(n)is True for n in r['checkIds'])
 assert bool(passes)==v['expected']['eligible']
for v in allcases['gpsVectors']:
 h=v['metric'];meters=v['metres']
 got=('VALID' if meters is not None and 0<=meters<=60 else 'RETRY') if h=='accuracy' else ('MATCH' if meters<=60 else 'WARNING' if meters<=120 else 'DRAFT_ONLY')if h=='normalAfter' else 'IN' if h=='centerlineWithinEnds' and meters<=60 else 'OUT'
 assert v['expected']==got
for f in root.rglob('*'):
 if f.suffix in ['.md','.json','.yaml']:
  s=f.read_text(encoding='utf-8')
  assert not re.search(r'\bW43\b|REFER_WARRANTY|CLOSED_WITH_REASON|warranty-resolution|\.mock\.json|RG-1214-RC3',s),f
  if f.suffix=='.md':
   for link in re.findall(r'\]\(([^)]+)\)',s):
    if link.startswith(('#','http','docs/roadguard/')):continue
    assert (f.parent/link.split('#')[0]).exists(),(f,link)
from copy import deepcopy
def example(k,name='standard',response=False):
 o=union[k][2];src=next(v for c,v in o['responses'].items()if c.startswith('2')) if response else o['requestBody']
 return deepcopy(src['content']['application/json']['examples'][name]['value'])
def reject(k,body):
 doc=contracts[k[0]]
 s=union[k][2]['requestBody']['content']['application/json']['schema']
 assert not OAS30Validator({'components':doc['components'],'allOf':[s]}).is_valid(body),k
for key in ('before','after'):
 obj=example('M07','normal');obj['entries'][0][key].pop();reject('M07',obj)
obj=example('M07');obj['entries'][0]['measurements'].pop('volumeM3');reject('M07',obj)
obj=example('M07');obj['entries'][0]['before'][0]['capture']['accuracyMeters']=60.01;reject('M07',obj)
obj=example('M07');obj['entries'][0]['localDefectId']=obj['entries'][0]['defectId'];reject('M07',obj)
obj=example('W03');obj['rules'].pop();reject('W03',obj)
obj=example('W19','reportPoint');obj['verificationTargets']=[];reject('W19',obj)
obj=example('W21');obj['contactConfirmed']=False;reject('W21',obj)
obj=example('W30');obj.pop('reason');reject('W30',obj)
obj=example('M10');obj['resultIds']=[];reject('M10',obj)
d2=example('W29',response=True)['rows'][1]
w2=example('W29','round2',True)
ack=example('M07','round2',True)['receipts'][0]
assert d2['attemptId']==example('W30','returnD2',True)['attemptId']
assert d2['defectId']==ack['defectId']==w2['rows'][1]['defectId']==example('M05','reworkAfterWarranty',True)['approvedItems'][0]['defectId']
assert w2['rows'][0]['state']=='ACCEPTED' and not w2['routeReleased']
assert w2['rows'][1]['attemptId']==example('W30','acceptD2',True)['attemptId']
assert example('M10','rework')['resultIds']==[ack['resultId']]
assert example('W31','round2')['round']==w2['round']==2 and example('W31',response=True)['routeReleased']
print('PASS 10 invalid requests rejected, A18 continuity')
print('PASS',counts,'examples',len(pairs),'pairs',len(cases),'scenarios',len(allcases['gpsVectors']),'GPS',len(allcases['potholeVectors']),'volume')
