<script setup lang="ts">
import { onMounted, onUnmounted, ref, shallowRef } from 'vue';
import { initializeApp } from 'firebase/app';
import { browserSessionPersistence, createUserWithEmailAndPassword, getAuth, getMultiFactorResolver, onAuthStateChanged, reload, sendEmailVerification, setPersistence, signInWithEmailAndPassword, signOut, TotpMultiFactorGenerator, updateProfile, type MultiFactorError, type MultiFactorResolver, type User } from 'firebase/auth';
import LiveApp from './LiveApp.vue';
import AccessHome from './AccessHome.vue';
import { canValidateClubTerritory } from './access-presentation';
import { AccessDirectoryUid, AccessSelf, WorkflowContext, type AccessSelf as AccessContext, type WorkflowContext as Workflow } from '@livepalmes/contracts';
const app=initializeApp({
  apiKey:'AIzaSyAFOL4tPzNm3NwDaEJ-tdNoBOer69TrrkY',
  authDomain:'livepalmes-test.firebaseapp.com',
  projectId:'livepalmes-test',
  storageBucket:'livepalmes-test.firebasestorage.app',
  messagingSenderId:'206080168534',
  appId:'1:206080168534:web:70dad29434b9878ecea1f7',
},'multisport-test');
const auth=getAuth(app);
const adminEnabled=import.meta.env.MODE === 'admin';
const user=shallowRef<User|null>(null), resolver=shallowRef<MultiFactorResolver|null>(null);
const accessContext=shallowRef<AccessContext|null>(null);
const workflow=shallowRef<Workflow|null>(null);
const invitation=shallowRef<{caseId:string;token:string}|null>(null);
const email=ref(''), password=ref(''), code=ref(''), factor=ref(''), busy=ref(true), authorized=ref(false), message=ref('');
const signup=ref(false),signupName=ref(''),verificationMessage=ref('');
let unsubscribe:(()=>void)|null=null;
let sequence=0;
function errorCode(e:unknown){return typeof e==='object'&&e!==null&&'code' in e?String(e.code):'';}
async function authenticatedRequest(path:string,signal?:AbortSignal,command?:unknown):Promise<unknown>{
 const current=auth.currentUser;
 if(!current)throw new Error('Connexion TEST requise.');
 const token=await current.getIdToken();
 const response=await fetch(path,{headers:{Authorization:'Bearer '+token,...(command!==undefined?{'Content-Type':'application/json'}:{})},cache:'no-store',...(signal?{signal}:{}),...(command!==undefined?{method:'POST',body:JSON.stringify(command)}:{})});
 const body=await response.json().catch(()=>null) as {error?:string;code?:string;blockers?:unknown}|null;
 if(!response.ok)throw Object.assign(new Error(body?.error??'Le référentiel TEST est indisponible.'),{status:response.status,code:body?.code,blockers:body?.blockers});
 return body;
}
function request(path:string,signal?:AbortSignal):Promise<unknown>{
 if(adminEnabled){
  if(path==='/api/multisport/disciplines')path='/api/multisport/admin/catalog';
  else if(path.startsWith('/api/multisport/directory?'))path=path.replace('/api/multisport/directory?','/api/multisport/admin/directory?');
 }
 return authenticatedRequest(path,signal);
}
function mutate(path:string,command:unknown):Promise<unknown>{
 const standard=Boolean(accessContext.value?.legacyGeneral)&&/^\/api\/multisport\/admin\/(?:disciplines|clubs\/[1-9][0-9]{0,19})$/.test(path);
 const account=/^\/api\/multisport\/admin\/access\/accounts\/([^/]+)$/.exec(path);
 let accountAllowed=false;
 if(account && accessContext.value?.managementAllowed){
  try{accountAllowed=AccessDirectoryUid.safeParse(decodeURIComponent(account[1]!)).success;}catch{accountAllowed=false;}
 }
 const workflowAllowed=Boolean(workflow.value&&/^\/api\/multisport\/admin\/workflows\/(?:requests|invitations|invitations\/accept|requests\/[0-9a-f-]{36}\/decision|invitations\/[0-9a-f-]{36}\/revoke)$/.test(path));
 const clubSpace=/^\/api\/multisport\/admin\/club-space\/([1-9][0-9]{0,19})$/.exec(path);
 const clubAllowed=Boolean(clubSpace&&accessContext.value?.grants.some(grant=>grant.effective&&grant.roleCode==='club'&&grant.scope.type==='club'&&grant.scope.clubId===clubSpace[1]));
 const territoryAllowed=canValidateClubTerritory(accessContext.value)&&/^\/api\/multisport\/admin\/club-territories\/[1-9][0-9]{0,19}$/.test(path);
 if(!adminEnabled || (!standard&&!accountAllowed&&!workflowAllowed&&!clubAllowed&&!territoryAllowed))throw new Error('Modification TEST indisponible.');
 return authenticatedRequest(path,undefined,command);
}
async function checkAccess(current:User|null){
 const stamp=++sequence;
 user.value=current;authorized.value=false;accessContext.value=null;workflow.value=null;message.value='';busy.value=true;
 try{
  if(current){
   let context:AccessContext|null=null,nextWorkflow:Workflow|null=null;
   if(adminEnabled){
    try {nextWorkflow=WorkflowContext.parse(await request('/api/multisport/admin/workflows/context'));context=nextWorkflow.access;}
    catch(reason){const status=(reason as {status?:number})?.status;if(status!==404&&status!==503)throw reason;context=AccessSelf.parse(await request('/api/multisport/admin/access/me'));}
   }
   if(!adminEnabled)await request('/api/multisport/disciplines');
   if(stamp===sequence){workflow.value=nextWorkflow;accessContext.value=context;authorized.value=true;}
  }
 }catch(e){if(stamp===sequence)message.value=e instanceof Error?e.message:'Accès TEST indisponible.';}
 finally{if(stamp===sequence)busy.value=false;}
}
async function login(){
 busy.value=true;message.value='';
 try{
  if(signup.value&&adminEnabled){if(!signupName.value.trim())throw new Error('Nom requis');const credentials=await createUserWithEmailAndPassword(auth,email.value.trim(),password.value);await updateProfile(credentials.user,{displayName:signupName.value.trim()});await sendEmailVerification(credentials.user);verificationMessage.value='Un lien de vérification a été envoyé à votre adresse.';signup.value=false;}
  else await signInWithEmailAndPassword(auth,email.value.trim(),password.value);
 }
 catch(e){
  if(errorCode(e)==='auth/multi-factor-auth-required'){
   const challenge=getMultiFactorResolver(auth,e as MultiFactorError);
   const hints=challenge.hints.filter(h=>h.factorId==='totp');
   if(hints.length){resolver.value=challenge;factor.value=hints[0]!.uid;message.value='';}
   else message.value='Méthode de double vérification indisponible. Contactez le responsable LivePalmes.';
  }else message.value=signup.value?'Création impossible. Si vous avez déjà un compte, connectez-vous avec celui-ci.':'Connexion refusée. Vérifiez vos identifiants TEST.';
 }finally{password.value='';busy.value=false;}
}
async function verifyFactor(){
 const challenge=resolver.value;
 if(!challenge || !/^[0-9]{6,8}$/.test(code.value)) {message.value='Saisissez le code de votre application.';return;}
 busy.value=true;message.value='';
 try{await challenge.resolveSignIn(TotpMultiFactorGenerator.assertionForSignIn(factor.value,code.value));resolver.value=null;}
 catch{message.value='Code incorrect ou expiré. Réessayez.';}
 finally{code.value='';busy.value=false;}
}
async function logout(){resolver.value=null;authorized.value=false;accessContext.value=null;workflow.value=null;message.value='';verificationMessage.value='';try{await signOut(auth);}catch{message.value='Déconnexion impossible. Rechargez la page.';}}
function receiveRights(context:AccessContext,nextWorkflow:Workflow|null){
 if(auth.currentUser?.uid!==context.uid || user.value?.uid!==context.uid)return;
 accessContext.value=context;workflow.value=nextWorkflow;
}
async function refreshWorkflow(){if(!auth.currentUser)return;try{const next=WorkflowContext.parse(await request('/api/multisport/admin/workflows/context'));workflow.value=next;accessContext.value=next.access;}catch(reason){verificationMessage.value=reason instanceof Error?reason.message:'Actualisation indisponible.';}}
async function verifyEmailAgain(){const current=auth.currentUser;if(!current)return;try{await reload(current);await current.getIdToken(true);await refreshWorkflow();verificationMessage.value=current.emailVerified?'Adresse e-mail vérifiée.':'Adresse e-mail encore en attente de vérification.';}catch{verificationMessage.value='Actualisation impossible.';}}
async function sendVerification(){const current=auth.currentUser;if(!current)return;try{await sendEmailVerification(current);verificationMessage.value='Un lien de vérification a été envoyé.';}catch{verificationMessage.value='Envoi momentanément indisponible.';}}
function readInvitation(){const match=/^#invitation=([0-9a-f-]{36})\.([0-9a-f]{64})$/.exec(location.hash);invitation.value=match?{caseId:match[1]!,token:match[2]!}:null;}
function consumeInvitation(){invitation.value=null;history.replaceState(null,'',location.pathname+location.search);void refreshWorkflow();}
onMounted(async()=>{
 readInvitation();window.addEventListener('hashchange',readInvitation);
 try{await setPersistence(auth,browserSessionPersistence);unsubscribe=onAuthStateChanged(auth,current=>{void checkAccess(current);});}
 catch{message.value='La connexion Firebase TEST est indisponible.';busy.value=false;}
});
onUnmounted(()=>{unsubscribe?.();window.removeEventListener('hashchange',readInvitation);});
</script>

<template>
  <LiveApp v-if="authorized && user && (!adminEnabled || accessContext?.legacyGeneral)" :key="user.uid" :request="request" :admin-mutate="adminEnabled ? mutate : undefined" :access-management="adminEnabled && accessContext?.managementAllowed===true" :club-access="adminEnabled&&accessContext?.grants.some(g=>g.effective&&g.roleCode==='club'&&g.scope.type==='club')===true" :workflow="workflow" :invitation="invitation" @workflow-changed="refreshWorkflow" @invitation-consumed="consumeInvitation" remote><template #session><template v-if="workflow&&!workflow.emailVerified"><button type="button" class="session-button" @click="sendVerification">Vérifier mon e-mail</button><button type="button" class="session-button" @click="verifyEmailAgain">J’ai vérifié mon e-mail</button></template><button type="button" class="session-button" @click="logout">Se déconnecter</button></template></LiveApp>
  <AccessHome v-else-if="authorized && user && adminEnabled && accessContext" :key="user.uid" :context="accessContext" :request="request" :workflow="workflow" :mutate="mutate" :invitation="invitation" @rights-refreshed="receiveRights" @workflow-changed="refreshWorkflow" @invitation-consumed="consumeInvitation"><template #session><template v-if="workflow&&!workflow.emailVerified"><button type="button" class="session-button" @click="sendVerification">Vérifier mon e-mail</button><button type="button" class="session-button" @click="verifyEmailAgain">J’ai vérifié mon e-mail</button></template><button type="button" class="session-button" @click="logout">Se déconnecter</button></template></AccessHome>
  <template v-else>
    <header class="site-header"><div class="header-inner"><span class="brand"><span class="brand-mark" aria-hidden="true">LP</span><span>LivePalmes <strong>Multisport</strong></span></span><span class="test-tag">TEST</span></div></header>
    <main class="auth-main">
      <section class="directory auth-card">
        <h1>Administration Multisport</h1>
        <p class="subtitle">{{ adminEnabled ? 'Connectez-vous avec votre compte LivePalmes TEST.' : 'Espace réservé aux administrateurs généraux de LivePalmes TEST.' }}</p>
        <p v-if="message" class="feedback blocked" role="alert">{{ message }}</p>
        <p v-if="busy && user" class="empty" role="status">Vérification des droits…</p>
        <template v-else-if="user"><button class="secondary" type="button" @click="logout">Se déconnecter</button></template>
        <form v-else-if="resolver" class="auth-form" @submit.prevent="verifyFactor">
          <h2>Double vérification</h2>
          <div v-if="resolver.hints.filter(h=>h.factorId==='totp').length>1"><label for="factor">Application</label><select id="factor" v-model="factor"><option v-for="h in resolver.hints.filter(h=>h.factorId==='totp')" :key="h.uid" :value="h.uid">{{ h.displayName??'Application' }}</option></select></div>
          <div><label for="totp">Code de vérification</label><input id="totp" v-model="code" inputmode="numeric" autocomplete="one-time-code" maxlength="8" required></div>
          <button class="primary" type="submit" :disabled="busy">Valider</button><button class="text-button" type="button" @click="resolver=null;code='';message=''">Annuler</button>
        </form>
        <form v-else class="auth-form" @submit.prevent="login">
          <div v-if="signup"><label for="signup-name">Nom et prénom</label><input id="signup-name" v-model="signupName" maxlength="180" autocomplete="name" required></div>
          <div><label for="admin-email">Adresse e-mail</label><input id="admin-email" v-model="email" type="email" autocomplete="username" required></div>
          <div><label for="admin-password">Mot de passe</label><input id="admin-password" v-model="password" type="password" :autocomplete="signup?'new-password':'current-password'" :minlength="signup?8:undefined" required></div>
          <button class="primary" type="submit" :disabled="busy">{{ busy?'Patientez…':signup?'Créer mon compte':'Se connecter' }}</button>
          <button v-if="adminEnabled" class="secondary" type="button" :disabled="busy" @click="signup=!signup;message='';password=''">{{ signup?'J’ai déjà un compte':'Créer un compte' }}</button>
        </form>
      </section>
    </main>
  </template>
  <p v-if="verificationMessage" class="verification-message" role="status">{{ verificationMessage }}</p>
</template>
<style src="./demo.css"></style>
<style>
.auth-main{max-width:510px;margin:2.5rem auto;padding:1rem}
.auth-card{padding:1.5rem;display:grid;gap:1rem}
.auth-card h1{font-size:1.6rem}
.auth-form{display:grid;gap:1rem}
.auth-form button{width:100%}
.session-button{min-height:44px;background:white;color:#103c58;padding:.45rem .8rem;border:1px solid #d6e0e6}
.verification-message{position:fixed;bottom:1rem;left:1rem;right:1rem;z-index:30;background:#e8f4ec;border:1px solid #9bbda7;padding:.7rem;border-radius:.5rem;max-width:600px;margin:auto}
</style>
