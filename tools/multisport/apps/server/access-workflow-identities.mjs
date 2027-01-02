import { FieldPath } from 'firebase-admin/firestore';
import { AccessUid } from '@livepalmes/contracts';
import { legacyNapRegionalScope } from './nap-access-mapping.mjs';
const clean=(value,max)=>typeof value==='string'&&value.trim()&&!/[\p{Cc}]/u.test(value)?value.trim().slice(0,max):null;
const normalizedEmail=value=>clean(value,254)?.toLowerCase()??null;
const missing=error=>error?.code==='auth/user-not-found';
function identity(uid,user,profile){
  const name=clean(user?.displayName,180)||clean([profile?.firstName,profile?.lastName].filter(Boolean).join(' '),180);
  return {uid,name,email:normalizedEmail(user?.email),emailVerified:user?.emailVerified===true,usable:Boolean(user&&!user.disabled&&(!profile||profile.status==='active')),profile};
}
export function createWorkflowIdentities({db,auth}){
  const users=db.collection('users');
  async function current(uid){
    const [snapshot,user]=await Promise.all([users.doc(uid).get(),auth.getUser(uid).catch(error=>{if(missing(error))return null;throw error;})]);
    return identity(uid,user,snapshot.exists?snapshot.data()||{}:null);
  }
  async function many(rawUids){
    const uids=[...new Set(rawUids)];if(uids.length>500||uids.some(uid=>!AccessUid.safeParse(uid).success||uid.includes('/')))throw Error('Identity bounds exceeded');
    const found=new Map();
    for(let start=0;start<uids.length;start+=100){
      const batch=uids.slice(start,start+100);
      const [profiles,accounts]=await Promise.all([db.getAll(...batch.map(uid=>users.doc(uid))),auth.getUsers(batch.map(uid=>({uid})))]);
      const p=new Map(profiles.map(doc=>[doc.id,doc.exists?doc.data()||{}:null]));const a=new Map(accounts.users.map(user=>[user.uid,user]));
      for(const uid of batch)found.set(uid,identity(uid,a.get(uid)??null,p.get(uid)??null));
    }
    return found;
  }
  async function byCapability(capability){
    const snapshot=await users.where(new FieldPath('capabilities',capability),'==',true).limit(501).get();
    if(snapshot.docs.length>500)throw Error('Historical administrator directory too large');
    return snapshot.docs.map(doc=>({uid:doc.id,profile:doc.data()||{}})).filter(row=>row.profile.status==='active');
  }
  return {current,many,
    async historicalRegional(){return (await byCapability('engagements.region.manage')).map(row=>({uid:row.uid,regionCode:legacyNapRegionalScope(row.profile)}));},
    async historicalGenerals(){return (await byCapability('admin.full')).map(row=>row.uid);}
  };
}
