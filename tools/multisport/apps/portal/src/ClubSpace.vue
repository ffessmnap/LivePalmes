<script setup lang="ts">
import { onMounted, onUnmounted, ref, reactive } from 'vue';
import {
  ClubSpaceList, ClubSpaceResponsiblePage, ClubSpaceInvitationPage,
  type ClubAdminMutation,
} from '@livepalmes/contracts';
import ClubAdmin from './ClubAdmin.vue';

const props=defineProps<{
  request:(path:string,signal?:AbortSignal)=>Promise<unknown>;
  mutate?:((path:string,command:ClubAdminMutation)=>Promise<unknown>)|undefined;
  workflowAvailable:boolean;
}>();
const emit=defineEmits<{showWorkflow:[];changed:[]}>();
type Club=ClubSpaceList['clubs'][number];
type PageKind='responsibles'|'invitations';
const base='/api/multisport/admin/club-space';
const clubs=ref<Club[]>([]);
const selected=ref<Club|null>(null);
const tab=ref<'detail'|'staff'>('detail');
const busy=ref(false);
const error=ref('');
const staffLoaded=ref(false);
const members=ref<ClubSpaceResponsiblePage>({members:[],nextCursor:null});
const invitations=ref<ClubSpaceInvitationPage>({invitations:[],nextCursor:null});
const status=reactive({
  responsibles:{busy:false,error:'',cursors:[null] as (string|null)[]},
  invitations:{busy:false,error:'',cursors:[null] as (string|null)[]},
});
let listController:AbortController|null=null;
let listSequence=0;
const controllers:Record<PageKind,AbortController|null>={responsibles:null,invitations:null};
const sequences:Record<PageKind,number>={responsibles:0,invitations:0};
const invitationStates={pending:'En attente',accepted:'Acceptée',revoked:'Retirée',expired:'Expirée'};
const date=(value:string)=>new Date(value).toLocaleDateString('fr-FR',{dateStyle:'medium'});
function message(reason:unknown,fallback:string){return reason instanceof Error?reason.message:fallback;}
async function loadClubs(){
  listController?.abort();
  const controller=new AbortController();listController=controller;
  const stamp=++listSequence;
  busy.value=true;error.value='';clubs.value=[];
  try{
    const page=ClubSpaceList.parse(await props.request(base,controller.signal));
    if(stamp===listSequence)clubs.value=page.clubs;
  }catch(reason){if(stamp===listSequence&&!controller.signal.aborted)error.value=message(reason,'Vos clubs sont momentanément indisponibles.');}
  finally{if(stamp===listSequence)busy.value=false;}
}
function clearStaff(){
  for(const kind of ['responsibles','invitations'] as const){
    controllers[kind]?.abort();sequences[kind]++;
    status[kind].busy=false;status[kind].error='';status[kind].cursors=[null];
  }
  members.value={members:[],nextCursor:null};
  invitations.value={invitations:[],nextCursor:null};
  staffLoaded.value=false;
}
function choose(club:Club){clearStaff();selected.value=club;tab.value='detail';}
function close(){clearStaff();selected.value=null;tab.value='detail';}
async function load(kind:PageKind){
  if(!selected.value)return;
  const clubId=selected.value.clubId;
  controllers[kind]?.abort();
  const controller=new AbortController();controllers[kind]=controller;
  const stamp=++sequences[kind],state=status[kind],cursor=state.cursors.at(-1);
  state.busy=true;state.error='';
  if(kind==='responsibles')members.value={members:[],nextCursor:null};
  else invitations.value={invitations:[],nextCursor:null};
  try{
    const raw=await props.request(base+'/'+encodeURIComponent(clubId)+'/'+kind+(cursor?'?'+new URLSearchParams({cursor}):''),controller.signal);
    if(stamp!==sequences[kind]||selected.value?.clubId!==clubId)return;
    const page=kind==='responsibles'?ClubSpaceResponsiblePage.parse(raw):ClubSpaceInvitationPage.parse(raw);
    if(page.nextCursor&&state.cursors.includes(page.nextCursor))throw new Error('La pagination est incohérente. Veuillez actualiser.');
    if('members' in page)members.value=page;else invitations.value=page;
  }catch(reason){if(stamp===sequences[kind]&&!controller.signal.aborted)state.error=message(reason,'La consultation est momentanément indisponible.');}
  finally{if(stamp===sequences[kind])state.busy=false;}
}
function next(kind:PageKind){
  const cursor=kind==='responsibles'?members.value.nextCursor:invitations.value.nextCursor;
  if(!status[kind].busy&&cursor){status[kind].cursors.push(cursor);void load(kind);}
}
function previous(kind:PageKind){if(!status[kind].busy&&status[kind].cursors.length>1){status[kind].cursors.pop();void load(kind);}}
function openStaff(){
  tab.value='staff';
  if(!staffLoaded.value){staffLoaded.value=true;void load('responsibles');void load('invitations');}
}
function refreshStaff(){clearStaff();openStaff();}
onMounted(()=>{void loadClubs();});
onUnmounted(()=>{listSequence++;listController?.abort();clearStaff();});
</script>

<template>
  <section class="club-space" aria-label="Mes clubs">
    <section v-if="!selected" class="directory club-space-card">
      <div class="club-space-heading">
        <h2>Clubs administrés</h2>
        <button class="secondary" :disabled="busy" @click="loadClubs">Actualiser mes clubs</button>
      </div>
      <p class="hint">Votre habilitation de club couvre ses disciplines actives et les coordonnées communes.</p>
      <p v-if="busy" class="empty" role="status">Chargement de vos clubs…</p>
      <p v-else-if="error" class="feedback blocked" role="alert">{{ error }}</p>
      <p v-else-if="!clubs.length" class="hint">Aucun club à administrer.</p>
      <div v-else class="club-space-list">
        <article v-for="club in clubs" :key="club.clubId" class="club-space-row">
          <h3>{{ club.name }}</h3>
          <button class="primary" :aria-label="'Gérer '+club.name" @click="choose(club)">Gérer le club</button>
        </article>
      </div>
    </section>
    <template v-else>
      <nav class="club-space-tabs" aria-label="Gestion du club">
        <button class="secondary" :aria-pressed="tab==='detail'" @click="tab='detail'">Coordonnées et disciplines</button>
        <button class="secondary" :aria-pressed="tab==='staff'" @click="openStaff">Responsables et invitations</button>
      </nav>
      <ClubAdmin v-show="tab==='detail'" :club-id="selected.clubId" club-space :request="request" :mutate="mutate" @close="close" @changed="emit('changed')" />
      <section v-if="tab==='staff'" class="directory club-space-card">
        <div class="club-space-heading">
          <h2>{{ selected.name }}</h2>
          <button class="secondary" @click="close">← Retour à mes clubs</button>
        </div>
        <div class="club-space-heading">
          <h3>Responsables et invitations</h3>
          <button class="secondary" :disabled="status.responsibles.busy||status.invitations.busy" @click="refreshStaff">Actualiser</button>
        </div>
        <div class="staff-panel">
          <h4>Responsables Multisport actifs</h4>
          <p v-if="status.responsibles.busy" class="hint" role="status">Chargement des responsables…</p>
          <p v-else-if="status.responsibles.error" class="feedback blocked" role="alert">{{ status.responsibles.error }}</p>
          <template v-else>
            <p v-if="!members.members.length" class="hint">Aucun responsable actif sur cette page.</p>
            <ul v-else class="staff-list">
              <li v-for="member in members.members" :key="member.uid">
                <strong>{{ member.name || member.email || member.uid }}</strong>
                <span v-if="member.name&&member.email">{{ member.email }}</span>
              </li>
            </ul>
          </template>
          <nav v-if="status.responsibles.cursors.length>1||members.nextCursor" class="pagination" aria-label="Pagination des responsables">
            <button class="secondary" :disabled="status.responsibles.busy||status.responsibles.cursors.length===1" @click="previous('responsibles')">← Précédent</button>
            <span>Page {{ status.responsibles.cursors.length }}</span>
            <button class="secondary" :disabled="status.responsibles.busy||!members.nextCursor" @click="next('responsibles')">Suivant →</button>
          </nav>
        </div>
        <div class="staff-panel">
          <h4>Invitations du club</h4>
          <p v-if="status.invitations.busy" class="hint" role="status">Chargement des invitations…</p>
          <p v-else-if="status.invitations.error" class="feedback blocked" role="alert">{{ status.invitations.error }}</p>
          <template v-else>
            <p v-if="!invitations.invitations.length" class="hint">Aucune invitation sur cette page.</p>
            <article v-for="invitation in invitations.invitations" :key="invitation.id" class="club-space-row">
              <div><strong>{{ invitation.email }}</strong><p class="hint">Créée le {{ date(invitation.createdAt) }} · Échéance {{ date(invitation.expiresAt) }}</p></div>
              <span class="state" :class="invitation.state==='accepted'?'active':invitation.state==='pending'?'dormant':'inactive'">{{ invitationStates[invitation.state] }}</span>
            </article>
          </template>
          <nav v-if="status.invitations.cursors.length>1||invitations.nextCursor" class="pagination" aria-label="Pagination des invitations">
            <button class="secondary" :disabled="status.invitations.busy||status.invitations.cursors.length===1" @click="previous('invitations')">← Précédent</button>
            <span>Page {{ status.invitations.cursors.length }}</span>
            <button class="secondary" :disabled="status.invitations.busy||!invitations.nextCursor" @click="next('invitations')">Suivant →</button>
          </nav>
          <button v-if="workflowAvailable" class="primary" @click="emit('showWorkflow')">Gérer les invitations</button>
        </div>
      </section>
    </template>
  </section>
</template>
<style scoped>
.club-space,.club-space-card,.staff-panel{display:grid;gap:.8rem;min-width:0}
.club-space-card{padding:1rem}
.club-space-card h2{font-size:1.2rem}
.club-space-card h3{font-size:1.05rem}
.club-space-card h4{font-size:.98rem;margin:0}
.club-space-heading,.club-space-tabs,.club-space-row{display:flex;align-items:center;justify-content:space-between;gap:.7rem;flex-wrap:wrap}
.club-space-tabs{justify-content:flex-start}
.club-space-tabs [aria-pressed="true"]{background:#dceaf3}
.club-space-list,.staff-list{display:grid;gap:.55rem;list-style:none;padding:0;margin:0}
.club-space-row,.staff-list li{padding:.75rem;border:1px solid #d6e0e6;border-radius:.45rem;min-width:0;overflow-wrap:anywhere}
.club-space-row>div{min-width:0;flex:1}
.staff-panel{padding:.9rem;border:1px solid #d6e0e6;border-radius:.45rem}
.staff-panel>button{justify-self:start}
.staff-list li{display:grid;gap:.25rem}
.staff-list span{font-size:.85rem;color:#526d7d}
.staff-panel .pagination{padding:.6rem 0 0}
@media(max-width:500px){
  .club-space-card,.staff-panel{padding:.65rem}
  .club-space-tabs button,.club-space-heading button,.club-space-row button,.staff-panel>button{width:100%}
}
</style>
