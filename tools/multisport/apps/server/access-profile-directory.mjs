import { FieldPath } from 'firebase-admin/firestore';
import { AccessDirectoryAccount, AccessDirectoryPage, AccessDirectoryRow, AccessDirectoryUid } from '@livepalmes/contracts';

const pageSize = 25;

export class AccessDirectoryError extends Error {
  constructor(status,code,message){super(message);this.name='AccessDirectoryError';this.status=status;this.code=code;}
}
const reject=(status,code,message)=>{throw new AccessDirectoryError(status,code,message);};
const boundedText=(value,limit)=>typeof value==='string'&&value.trim() ? value.trim().slice(0,limit) : null;
function uidValue(value){const parsed=AccessDirectoryUid.safeParse(value);if(!parsed.success)reject(400,'INVALID_UID','Identifiant de compte invalide.');return parsed.data;}
function directoryQuery(params){
  const keys=[...params.keys()];
  if(keys.some(key=>!['search','cursor'].includes(key))||new Set(keys).size!==keys.length)reject(400,'INVALID_QUERY','Paramètre de recherche invalide.');
  const search=params.get('search')?.trim()||'';
  if(search.length>254||/[\p{Cc}]/u.test(search))reject(400,'INVALID_QUERY','Recherche invalide.');
  const value=params.get('cursor');let cursor=null;
  if(value){
    if(search||value.length>512||!/^[A-Za-z0-9_-]+$/.test(value))reject(400,'INVALID_CURSOR','Page de comptes invalide.');
    try{const parsed=JSON.parse(Buffer.from(value,'base64url').toString('utf8'));if(Object.keys(parsed).length!==1)throw Error();cursor=uidValue(parsed.uid);}catch{reject(400,'INVALID_CURSOR','Page de comptes invalide.');}
  }
  return {search,cursor};
}
function profileStatus(profile,authUser,multisportOnly=false){
  if(authUser===null)return 'unknown';
  if(authUser?.disabled===true)return 'inactive';
  if(profile?.status==='active')return 'active';
  if(multisportOnly&&!profile&&authUser?.emailVerified===true)return 'active';
  if(['inactive','suspended','archived','disabled'].includes(profile?.status))return 'inactive';
  if(profile?.status==='pending')return 'pending';
  return 'unknown';
}
function row(uid,profile,authUser,multisportOnly=false){
  const firstName=boundedText(profile?.firstName,90),lastName=boundedText(profile?.lastName,90);
  return AccessDirectoryRow.parse({uid,email:boundedText(authUser?.email??profile?.email,254),
    displayName:boundedText(authUser?.displayName??profile?.displayName,180)||boundedText([firstName,lastName].filter(Boolean).join(' '),180),firebaseStatus:profileStatus(profile,authUser,multisportOnly),legacyGeneral:profile?.capabilities?.['admin.full']===true});
}
const isMissingAuth=e=>e?.code==='auth/user-not-found';
function profileCapabilities(profile){
  return Object.entries(profile?.capabilities??{}).filter(([code,enabled])=>enabled===true&&typeof code==='string'&&code.length>0&&code.length<=80).map(([code])=>code).sort().slice(0,128);
}

// Reuse the NAP account profile collection and the Firebase account identity.
// This adapter only reads Auth/Firestore and never updates claims or profiles.
export function createAccessProfileDirectory({db,auth,documentId=FieldPath.documentId,allowMultisportOnly=async()=>false}){
  const users=db.collection('users');
  async function profileFor(uid){const snapshot=await users.doc(uid).get();return snapshot.exists?snapshot.data()||{}:null;}
  async function authFor(uid){try{return await auth.getUser(uid);}catch(error){if(isMissingAuth(error))return null;throw error;}}
  async function wasRegistered(uid,access){
    if(!access)return false;
    const [summary]=await access.summaries([uid]);
    return summary?.uid===uid&&['active','suspended'].includes(summary.msStatus);
  }
  async function target(rawUid,access){
    const uid=uidValue(rawUid);
    const [profile,authUser]=await Promise.all([profileFor(uid),authFor(uid)]);
    if(!profile&&!authUser&&!(await wasRegistered(uid,access)))reject(404,'ACCOUNT_NOT_FOUND','Compte Firebase TEST introuvable.');
    const multisportOnly=Boolean(!profile&&authUser?.emailVerified===true&&await allowMultisportOnly());
    const targetActive=Boolean(authUser&&!authUser.disabled&&(profile?.status==='active'||multisportOnly));
    return {account:row(uid,profile,authUser,multisportOnly),targetActive,legacyCapabilities:profileCapabilities(profile)};
  }
  async function list(params,access){
    const {search,cursor}=directoryQuery(params);
    if(search){
      if(search.includes('@')){
        let user;
        try{user=await auth.getUserByEmail(search);}catch(error){if(!isMissingAuth(error))throw error;}
        if(user){
          const uid=uidValue(user.uid),profile=await profileFor(uid);
          const multisportOnly=Boolean(!profile&&user.emailVerified===true&&await allowMultisportOnly());
          return AccessDirectoryPage.parse({accounts:[row(uid,profile,user,multisportOnly)],nextCursor:null});
        }
        // A custom Firebase UID can itself contain an @; a missing email
        // must not hide an exact existing profile identifier.
        if(!AccessDirectoryUid.safeParse(search).success)return AccessDirectoryPage.parse({accounts:[],nextCursor:null});
      }
      const uid=uidValue(search);const profile=await profileFor(uid);
      if(!profile){
        // A NAP account can have been deleted from Auth and Firestore while its
        // historical Multisport grants still exist. Exact UID lookup permits cleanup.
        const registered=await wasRegistered(uid,access),multisportOnly=await allowMultisportOnly();
        if(!registered&&!multisportOnly)return AccessDirectoryPage.parse({accounts:[],nextCursor:null});
        const authUser=await authFor(uid);
        if(!registered&&!authUser)return AccessDirectoryPage.parse({accounts:[],nextCursor:null});
        return AccessDirectoryPage.parse({accounts:[row(uid,null,authUser,multisportOnly)],nextCursor:null});
      }
      return AccessDirectoryPage.parse({accounts:[row(uid,profile,undefined)],nextCursor:null});
    }
    let query=users.orderBy(documentId());
    if(cursor)query=query.startAfter(cursor);
    const snapshot=await query.limit(pageSize+1).get();
    const page=snapshot.docs.slice(0,pageSize),last=page.at(-1);
    return AccessDirectoryPage.parse({accounts:page.map(doc=>row(uidValue(doc.id),doc.data()||{},undefined)),nextCursor:snapshot.docs.length>pageSize&&last?Buffer.from(JSON.stringify({uid:last.id})).toString('base64url'):null});
  }
  async function detail(rawUid,access){
    const {account,legacyCapabilities}=await target(rawUid,access);
    const stored=await access.detail(account.uid);
    if(stored.uid!==account.uid)throw Error('UID mismatch');
    return AccessDirectoryAccount.parse({...account,msStatus:stored.msStatus,revision:stored.revision,grants:stored.grants,legacyCapabilities});
  }
  return {list,target,detail};
}
