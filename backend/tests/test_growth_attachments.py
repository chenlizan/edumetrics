from io import BytesIO
from uuid import uuid4
from PIL import Image
from fastapi.testclient import TestClient
from sqlalchemy import inspect, select
from sqlalchemy.orm import Session
from app.main import app
from app.models import PersonalGrowthAttachment, PersonalGrowthEntry, Student, User
from app import growth_attachments as module
from test_api import harness

ROOT='/api/v1/student-portal/entries'

def png():
    out=BytesIO();Image.new('RGB',(20,20),'blue').save(out,format='PNG');return out.getvalue()

def entry(c):
    r=c.post(ROOT,json=dict(id=str(uuid4()),kind='activity',title='活动照片',occurredOn='2025-01-01',category='其他',body='私人材料'))
    assert r.status_code==201,r.text
    return r.json()

def upload(c,e,name='照片.png',content=None,request_id=None,version=None):
    return c.post(ROOT+'/'+e['id']+'/attachments',data={'id':request_id or str(uuid4()),'expectedVersion':version or e['version']},files={'file':(name,png() if content is None else content,'application/octet-stream')})


def test_upload_download_metadata_and_delete_record(harness):
    engine,login=harness;c=login('student');e=entry(c);before=c.get('/api/v1/student-portal/overview').json()
    r=upload(c,e,name='志愿活动照片.png');assert r.status_code==201,r.text
    data=r.json();e=data['entry'];a=data['items'][0]
    assert e['version']==2 and e['attachmentCount']==1
    assert set(a)=={'id','filename','mediaType','size','createdAt'} and a['size']==len(png())
    with Session(engine) as db:
        row=db.get(PersonalGrowthAttachment,a['id']);assert 'content' in inspect(row).unloaded
    downloaded=c.get(ROOT+'/'+e['id']+'/attachments/'+a['id']+'/download')
    assert downloaded.content==png()
    assert downloaded.headers['content-type']=='application/octet-stream'
    assert downloaded.headers['cache-control']=='no-store'
    assert downloaded.headers['x-content-type-options']=='nosniff'
    assert "filename*=UTF-8''" in downloaded.headers['content-disposition']
    assert c.get('/api/v1/student-portal/overview').json()==before
    assert c.delete(ROOT+'/'+e['id']+'?expectedVersion=1').status_code==409
    assert c.delete(ROOT+'/'+e['id']+'?expectedVersion=2').status_code==200
    assert c.get(ROOT+'/'+e['id']+'/attachments').status_code==404
    assert c.get(ROOT+'/'+e['id']+'/attachments/'+a['id']+'/download').status_code==404
    with Session(engine) as db:
        row=db.get(PersonalGrowthAttachment,a['id']);assert row.content==b'' and row.size==0 and row.filename=='' and row.deleted
        assert db.get(PersonalGrowthEntry,e['id']).attachment_count==0


def test_roles_csrf_binding_owner_and_cross_entry(harness):
    engine,login=harness;c=login('student');e=entry(c);a=upload(c,e).json()['items'][0]
    path=ROOT+'/'+e['id']+'/attachments'
    assert TestClient(app).get(path).status_code==401
    assert c.post(path,data={'id':str(uuid4()),'expectedVersion':2},files={'file':('x.png',png())},headers={'X-CSRF-Token':'bad'}).status_code==403
    for role in ['teacher','school','bureau']:
        actor=login(role)
        assert actor.get(path).status_code==403
        assert actor.get(path+'/'+a['id']+'/download').status_code==403
        assert upload(actor,e).status_code==403
        assert actor.delete(path+'/'+a['id']+'?expectedVersion=2').status_code==403
    another=entry(c)
    assert c.get(ROOT+'/'+another['id']+'/attachments/'+a['id']+'/download').status_code==404
    assert c.delete(ROOT+'/'+another['id']+'/attachments/'+a['id']+'?expectedVersion=1').status_code==404
    with Session(engine) as db:
        db.get(User,'student').student_id='p2';db.commit()
    assert c.get(path).status_code==404
    assert c.get(path+'/'+a['id']+'/download').status_code==404
    assert upload(c,e).status_code==404
    with Session(engine) as db:
        db.get(User,'student').student_id='p1';db.get(PersonalGrowthEntry,e['id']).owner_id='teacher';db.commit()
    assert c.get(path).status_code==404
    with Session(engine) as db:
        db.get(PersonalGrowthEntry,e['id']).owner_id='student';db.get(Student,'p1').school_id='s2';db.commit()
    assert c.get(path+'/'+a['id']+'/download').status_code==404


def test_idempotency_conflicts_and_tombstone(harness):
    engine,login=harness;c=login('student');e=entry(c);ident=str(uuid4())
    first=upload(c,e,request_id=ident).json()
    assert upload(c,e,request_id=ident).json()==first
    assert upload(c,e).json()==first  # Same name and bytes with a new request id.
    assert upload(c,e,name='renamed.png',request_id=ident).status_code==409
    assert upload(c,e,name='another.png').status_code==409
    changed=c.patch(ROOT+'/'+e['id'],json={k:e[k] for k in ['kind','title','occurredOn','category','body']}|{'expectedVersion':1})
    assert changed.status_code==409
    path=ROOT+'/'+e['id']+'/attachments/'+ident
    assert c.delete(path+'?expectedVersion=1').status_code==409
    removed=c.delete(path+'?expectedVersion=2');assert removed.status_code==200,removed.text
    assert removed.json()['entry']['attachmentCount']==0 and removed.json()['entry']['version']==3
    assert c.delete(path+'?expectedVersion=2').json()==removed.json()
    assert upload(c,e,request_id=ident,version=3).status_code==409
    assert c.get(path+'/download').status_code==404
    with Session(engine) as db:
        assert db.get(PersonalGrowthAttachment,ident).content==b''


def test_formats_sizes_and_filename_validation(harness):
    _,login=harness;c=login('student');e=entry(c)
    bad=[('x.png',b''),('x.svg',b'<svg/>'),('x.html',b'<script/>'),('x.png',b'not an image'),('x.jpg',png()),('x.pdf',png()),('../x.png',png()),('..\\x.png',png()),('x\u202epng.png',png()),('x'*161+'.png',png())]
    for name,content in bad:
        r=upload(c,e,name=name,content=content);assert r.status_code==422,(name,r.text)
    assert upload(c,e,name='large.pdf',content=b'%PDF-1.4\n'+b'0'*(5*1024*1024)+b'\n%%EOF').status_code==413
    exact=b'%PDF-1.4\n'+b'%'*(5*1024*1024-15)+b'\n%%EOF'
    assert len(exact)==5*1024*1024
    r=upload(c,e,name='limit.pdf',content=exact);assert r.status_code==201,r.text
    e=r.json()['entry'];out=BytesIO();Image.new('RGB',(10,10),'red').save(out,format='JPEG')
    assert upload(c,e,name='JPEG.JPG',content=out.getvalue()).status_code==201


def test_count_limit_quota_and_capacity_released(harness,monkeypatch):
    _,login=harness;c=login('student');e=entry(c);rows=[]
    for i in range(5):
        r=upload(c,e,name=f'{i}.png');assert r.status_code==201,r.text;e=r.json()['entry'];rows=r.json()['items']
    assert upload(c,e,name='six.png').status_code==422
    assert upload(c,e,name='0.png').status_code==201
    r=c.delete(ROOT+'/'+e['id']+'/attachments/'+rows[0]['id']+'?expectedVersion='+str(e['version']));e=r.json()['entry']
    assert upload(c,e,name='six.png').status_code==201
    monkeypatch.setattr(module,'MAX_ACCOUNT',5*len(png()))
    e2=entry(c)
    assert upload(c,e2).status_code==422
    e=c.get(ROOT+'/'+e['id']).json();assert c.delete(ROOT+'/'+e['id']+'?expectedVersion='+str(e['version'])).status_code==200
    assert upload(c,e2).status_code==201


def test_streamed_request_limit_and_oversized_pixels(harness,monkeypatch):
    _,login=harness;c=login('student');e=entry(c)
    monkeypatch.setattr(module,'MAX_REQUEST',100)
    r=c.post(ROOT+'/'+e['id']+'/attachments',content=(part for part in [b'x'*60,b'x'*60]),headers={'Content-Type':'multipart/form-data; boundary=xyz'})
    assert r.status_code==413
    monkeypatch.setattr(module,'MAX_REQUEST',6*1024*1024)
    out=BytesIO();Image.new('1',(5000,4001)).save(out,format='PNG')
    assert upload(c,e,name='pixels.png',content=out.getvalue()).status_code==422
