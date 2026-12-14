<script setup>
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue';
import { RouterLink } from 'vue-router';
import { WEEKDAYS, DEFAULT_BUTTON_LABEL, parseSchedule, mapTeachers, whatsappLink } from '../data/site.js';

const PASSWORD_KEY = 'cotelier-admin-password';

const password = ref(sessionStorage.getItem(PASSWORD_KEY) || '');
const authed = ref(false);
const loading = ref(false);
const saving = ref(false);
const error = ref('');
const success = ref(null); // { commit }

const data = ref(null);
const sha = ref(null);
const original = ref('');

const tab = ref('schedule');
const openItem = ref(null);

const dirty = computed(() => data.value && JSON.stringify(data.value) !== original.value);
const teachersById = computed(() => (data.value ? mapTeachers(data.value.teachers) : {}));

// ---------- API ----------
async function api(method, body) {
    const res = await fetch('/api/content', {
        method,
        headers: { 'Content-Type': 'application/json', 'x-admin-password': password.value },
        body: body ? JSON.stringify(body) : undefined,
    });
    let json = {};
    try {
        json = await res.json();
    } catch {
        throw new Error(
            res.status === 404
                ? 'API não encontrada. Rodando localmente? Use "vercel dev" em vez de "npm run dev".'
                : `Erro ${res.status}`
        );
    }
    if (!res.ok) throw Object.assign(new Error(json.error || `Erro ${res.status}`), { status: res.status });
    return json;
}

async function load() {
    loading.value = true;
    error.value = '';
    success.value = null;
    try {
        const json = await api('GET');
        data.value = json.data;
        sha.value = json.sha;
        original.value = JSON.stringify(json.data);
        authed.value = true;
        sessionStorage.setItem(PASSWORD_KEY, password.value);
    } catch (e) {
        error.value = e.message;
        if (e.status === 401) {
            authed.value = false;
            sessionStorage.removeItem(PASSWORD_KEY);
        }
    } finally {
        loading.value = false;
    }
}

async function save() {
    saving.value = true;
    error.value = '';
    success.value = null;
    try {
        const json = await api('PUT', { data: data.value, sha: sha.value });
        sha.value = json.sha;
        original.value = JSON.stringify(data.value);
        success.value = { commit: json.commit };
    } catch (e) {
        error.value = e.message;
    } finally {
        saving.value = false;
    }
}

function discard() {
    if (!confirm('Descartar todas as alterações não salvas?')) return;
    data.value = JSON.parse(original.value);
    openItem.value = null;
}

function downloadJson() {
    const blob = new Blob([JSON.stringify(data.value, null, 2) + '\n'], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'site.json';
    a.click();
    URL.revokeObjectURL(a.href);
}

function logout() {
    if (dirty.value && !confirm('Há alterações não salvas. Sair mesmo assim?')) return;
    sessionStorage.removeItem(PASSWORD_KEY);
    password.value = '';
    authed.value = false;
    data.value = null;
}

// ---------- Horários ----------
const scheduleByDay = computed(() =>
    WEEKDAYS.map((day) => ({ day, items: data.value.schedule.filter((c) => c.day === day) }))
);

function addClass(day) {
    const item = {
        day,
        title: '',
        teacherId: null,
        available: true,
        schedule: '',
        description: '',
        buttonLabel: DEFAULT_BUTTON_LABEL,
        whatsappMessage: 'Olá! Gostaria de informações sobre o curso ',
    };
    // insere depois da última aula do mesmo dia (ou no fim)
    const list = data.value.schedule;
    const lastIdx = list.map((c) => c.day).lastIndexOf(day);
    list.splice(lastIdx === -1 ? list.length : lastIdx + 1, 0, item);
    openItem.value = item;
}

function duplicateClass(item) {
    const list = data.value.schedule;
    const copy = { ...item, title: item.title + ' (cópia)' };
    list.splice(list.indexOf(item) + 1, 0, copy);
    openItem.value = copy;
}

// Troca o nome do dia de origem pelo de destino num texto, mantendo plural e maiúscula.
// Ex.: "Terças-feiras das *14h*" (Terça -> Quinta) => "Quintas-feiras das *14h*"
function replaceDayName(text, fromDay, toDay) {
    if (!text) return text;
    const stem = (day) => day.replace('-feira', '');
    const from = stem(fromDay).toLowerCase();
    const to = stem(toDay).toLowerCase();
    const toIsFeira = toDay.includes('-feira');
    // artigo/preposição antes do dia: "nas terças" -> "nos sábados", "às terças" -> "aos sábados"
    const fem = { a: 'a', as: 'as', na: 'na', nas: 'nas', da: 'da', das: 'das', 'à': 'à', 'às': 'às', o: 'a', os: 'as', no: 'na', nos: 'nas', do: 'da', dos: 'das', ao: 'à', aos: 'às' };
    const masc = { a: 'o', as: 'os', na: 'no', nas: 'nos', da: 'do', das: 'dos', 'à': 'ao', 'às': 'aos', o: 'o', os: 'os', no: 'no', nos: 'nos', do: 'do', dos: 'dos', ao: 'ao', aos: 'aos' };
    const re = new RegExp(`(?:(^|[\\s(])(n?as?|d?as?|n?os?|d?os?|às?|aos?)\\s)?(${from})(s?)(-feira(s?))?`, 'gi');
    return text.replace(re, (match, before, article, word, plural, feira, feiraPlural) => {
        const isPlural = Boolean(plural || feiraPlural);
        let out = to + (isPlural ? 's' : '');
        if (toIsFeira) out += '-feira' + (isPlural ? 's' : '');
        if (word[0] === word[0].toUpperCase()) out = out[0].toUpperCase() + out.slice(1);
        if (!article) return out;
        let art = (toIsFeira ? fem : masc)[article.toLowerCase()] || article;
        if (article[0] === article[0].toUpperCase()) art = art[0].toUpperCase() + art.slice(1);
        return `${before}${art} ${out}`;
    });
}

const copyNotice = ref('');

function copyToDay(item, day) {
    if (!day) return;
    const copy = {
        ...item,
        day,
        schedule: replaceDayName(item.schedule, item.day, day),
        whatsappMessage: replaceDayName(item.whatsappMessage, item.day, day),
    };
    const list = data.value.schedule;
    const lastIdx = list.map((c) => c.day).lastIndexOf(day);
    list.splice(lastIdx === -1 ? list.length : lastIdx + 1, 0, copy);
    openItem.value = copy;
    copyNotice.value = `Aula copiada para ${day}. Confira o horário antes de salvar.`;
    setTimeout(() => (copyNotice.value = ''), 6000);
    nextTick(() => {
        document.querySelector(`[data-class-idx="${list.indexOf(copy)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
}

function removeClass(item) {
    if (!confirm(`Excluir a aula "${item.title || 'sem título'}" (${item.day})?`)) return;
    const list = data.value.schedule;
    list.splice(list.indexOf(item), 1);
}

function moveClass(item, dir) {
    const list = data.value.schedule;
    const sameDay = list.map((c, i) => (c.day === item.day ? i : -1)).filter((i) => i !== -1);
    const pos = sameDay.indexOf(list.indexOf(item));
    const target = sameDay[pos + dir];
    if (target === undefined) return;
    const from = list.indexOf(item);
    [list[from], list[target]] = [list[target], list[from]];
}

function changeDay(item, newDay) {
    // move a aula para o fim do novo dia, para não ficar perdida no meio de outro grupo
    const list = data.value.schedule;
    list.splice(list.indexOf(item), 1);
    item.day = newDay;
    const lastIdx = list.map((c) => c.day).lastIndexOf(newDay);
    list.splice(lastIdx === -1 ? list.length : lastIdx + 1, 0, item);
}

// ---------- Professores ----------
function addTeacher() {
    const id = Math.max(0, ...data.value.teachers.map((t) => t.id)) + 1;
    const t = { id, name: '', role: '', bio: '', fullBio: '', image: '', instagram: '', instagramLabel: '' };
    data.value.teachers.push(t);
    openItem.value = t;
}

function removeTeacher(t) {
    const used = data.value.schedule.filter((c) => c.teacherId === t.id);
    const msg = used.length
        ? `"${t.name}" está em ${used.length} aula(s), que ficarão sem professor. Excluir mesmo assim?`
        : `Excluir "${t.name || 'professor sem nome'}"?`;
    if (!confirm(msg)) return;
    used.forEach((c) => (c.teacherId = null));
    data.value.teachers.splice(data.value.teachers.indexOf(t), 1);
}

function move(list, item, dir) {
    const i = list.indexOf(item);
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
}

function syncInstagramLabel(t) {
    const m = (t.instagram || '').match(/instagram\.com\/([^/?#]+)/i);
    if (m && !t.instagramLabel) t.instagramLabel = '@' + m[1];
}

// ---------- Pintura em Tela ----------
function addPintura() {
    data.value.pinturaEmTela.push({ dia: 'Terça-feira', faixa: '', publico: '' });
}

// ---------- Ciclo de vida ----------
const beforeUnload = (e) => {
    if (dirty.value) {
        e.preventDefault();
        e.returnValue = '';
    }
};

let robots;
onMounted(() => {
    robots = document.createElement('meta');
    robots.name = 'robots';
    robots.content = 'noindex, nofollow';
    document.head.appendChild(robots);
    window.addEventListener('beforeunload', beforeUnload);
    if (password.value) load();
});

onUnmounted(() => {
    robots?.remove();
    window.removeEventListener('beforeunload', beforeUnload);
});

const toggle = (item) => (openItem.value = openItem.value === item ? null : item);

const input = 'w-full border border-stone-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-stone-400 bg-white';
const label = 'block text-xs font-semibold text-stone-600 mb-1 uppercase tracking-wide';
const btn = 'px-3 py-1.5 rounded text-sm border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-40';
</script>

<template>
<div class="min-h-screen bg-stone-100 text-stone-800">
    <!-- Login -->
    <div v-if="!authed" class="min-h-screen flex items-center justify-center p-4">
        <form @submit.prevent="load" class="bg-white rounded-lg shadow p-8 w-full max-w-sm space-y-4">
            <h1 class="font-lora text-2xl text-center">Painel Cotelier</h1>
            <div>
                <label :class="label" for="pwd">Senha</label>
                <input id="pwd" v-model="password" type="password" autocomplete="current-password" :class="input" autofocus />
            </div>
            <p v-if="error" class="text-sm text-red-600">{{ error }}</p>
            <button type="submit" :disabled="loading || !password" class="w-full bg-stone-800 text-white rounded py-2 hover:bg-stone-700 disabled:opacity-50">
                {{ loading ? 'Entrando…' : 'Entrar' }}
            </button>
            <RouterLink to="/" class="block text-center text-sm text-stone-500 hover:underline">Voltar ao site</RouterLink>
        </form>
    </div>

    <!-- Painel -->
    <div v-else-if="data" class="pb-32">
        <header class="bg-white border-b border-stone-200 sticky top-0 z-20">
            <div class="max-w-5xl mx-auto px-4 py-3 flex flex-wrap items-center gap-3 justify-between">
                <h1 class="font-lora text-xl">Painel Cotelier</h1>
                <nav class="flex gap-1">
                    <button v-for="t in [['schedule', 'Horários'], ['teachers', 'Professores'], ['pintura', 'Pintura em Tela'], ['config', 'Configurações']]"
                        :key="t[0]" @click="tab = t[0]; openItem = null"
                        class="px-3 py-1.5 rounded text-sm"
                        :class="tab === t[0] ? 'bg-stone-800 text-white' : 'hover:bg-stone-100'">
                        {{ t[1] }}
                    </button>
                </nav>
                <div class="flex gap-2">
                    <RouterLink to="/" target="_blank" :class="btn">Ver site</RouterLink>
                    <button @click="logout" :class="btn">Sair</button>
                </div>
            </div>
        </header>

        <main class="max-w-5xl mx-auto px-4 py-6 space-y-6">
            <!-- ===== HORÁRIOS ===== -->
            <template v-if="tab === 'schedule'">
                <p class="text-sm text-stone-600 bg-white rounded p-3 border border-stone-200">
                    Dica: no campo <b>Horário</b>, coloque o trecho entre <code>*asteriscos*</code> para ele aparecer
                    <b><u>destacado</u></b>. Cada linha vira um parágrafo.
                </p>

                <section v-for="group in scheduleByDay" :key="group.day">
                    <div class="flex items-center justify-between mb-2">
                        <h2 class="font-lora text-xl">{{ group.day }} <span class="text-sm text-stone-400">({{ group.items.length }})</span></h2>
                        <button @click="addClass(group.day)" :class="btn">+ Adicionar aula</button>
                    </div>
                    <p v-if="!group.items.length" class="text-sm text-stone-400 italic mb-4">Nenhuma aula — este dia não aparece no site.</p>

                    <div class="space-y-2">
                        <div v-for="(item, i) in group.items" :key="i" :data-class-idx="data.schedule.indexOf(item)" class="bg-white rounded-lg border border-stone-200 shadow-sm">
                            <div class="flex items-center gap-3 p-3 cursor-pointer" @click="toggle(item)">
                                <img v-if="teachersById[item.teacherId]" :src="teachersById[item.teacherId].image" class="w-8 h-8 rounded-full object-cover" />
                                <div class="flex-1 min-w-0">
                                    <p class="font-semibold truncate">{{ item.title || '(sem título)' }}</p>
                                    <p class="text-sm text-stone-500 truncate">
                                        {{ parseSchedule(item.schedule).flat().filter(p => p.bold).map(p => p.text).join(' · ') || 'sem horário' }}
                                        — {{ teachersById[item.teacherId]?.name || 'sem professor' }}
                                    </p>
                                </div>
                                <span class="text-xs px-2 py-0.5 rounded-full" :class="item.available ? 'bg-blue-100 text-blue-700' : 'bg-red-100 text-red-700'">
                                    {{ item.available ? 'Disponível' : 'Indisponível' }}
                                </span>
                                <div class="flex gap-1" @click.stop>
                                    <button @click="moveClass(item, -1)" :disabled="i === 0" :class="btn" title="Subir">↑</button>
                                    <button @click="moveClass(item, 1)" :disabled="i === group.items.length - 1" :class="btn" title="Descer">↓</button>
                                </div>
                            </div>

                            <div v-if="openItem === item" class="border-t border-stone-200 p-4 grid gap-4 md:grid-cols-2">
                                <div class="md:col-span-2">
                                    <label :class="label">Título</label>
                                    <input v-model="item.title" :class="input" />
                                </div>
                                <div>
                                    <label :class="label">Dia</label>
                                    <select :value="item.day" @change="changeDay(item, $event.target.value)" :class="input">
                                        <option v-for="d in WEEKDAYS" :key="d">{{ d }}</option>
                                    </select>
                                </div>
                                <div>
                                    <label :class="label">Professor(a)</label>
                                    <select v-model="item.teacherId" :class="input">
                                        <option :value="null">— sem professor —</option>
                                        <option v-for="t in data.teachers" :key="t.id" :value="t.id">{{ t.name }}</option>
                                    </select>
                                </div>
                                <div class="md:col-span-2">
                                    <label :class="label">Horário</label>
                                    <textarea v-model="item.schedule" rows="2" :class="input" placeholder="Terças-feiras das *14h às 15:30h* - Faixa etária: acima de 12 anos"></textarea>
                                    <div class="mt-2 text-sm text-stone-600 bg-stone-50 rounded p-2 border border-dashed border-stone-300">
                                        <span class="text-xs text-stone-400 block mb-1">Prévia:</span>
                                        <p v-for="(line, li) in parseSchedule(item.schedule)" :key="li">
                                            <template v-for="(part, pi) in line" :key="pi"><b v-if="part.bold"><u>{{ part.text }}</u></b><template v-else>{{ part.text }}</template></template>
                                        </p>
                                    </div>
                                </div>
                                <div class="md:col-span-2">
                                    <label :class="label">Descrição</label>
                                    <textarea v-model="item.description" rows="3" :class="input"></textarea>
                                </div>
                                <div>
                                    <label :class="label">Texto do botão</label>
                                    <input v-model="item.buttonLabel" :class="input" :placeholder="DEFAULT_BUTTON_LABEL" />
                                </div>
                                <div class="flex items-end">
                                    <label class="flex items-center gap-2 text-sm">
                                        <input type="checkbox" v-model="item.available" class="w-4 h-4" />
                                        Turma disponível (com vagas)
                                    </label>
                                </div>
                                <div class="md:col-span-2">
                                    <label :class="label">Mensagem do WhatsApp</label>
                                    <input v-model="item.whatsappMessage" :class="input" />
                                    <a :href="whatsappLink(data.whatsappNumber, item.whatsappMessage)" target="_blank" class="text-xs text-green-700 hover:underline">testar link</a>
                                </div>
                                <div class="md:col-span-2 flex flex-wrap gap-2 justify-end items-center">
                                    <select
                                        :class="btn"
                                        title="Cria uma cópia desta aula, com os mesmos dados, no dia escolhido"
                                        @change="copyToDay(item, $event.target.value); $event.target.value = ''"
                                    >
                                        <option value="">Copiar para…</option>
                                        <option v-for="d in WEEKDAYS" :key="d" :value="d">{{ d }}</option>
                                    </select>
                                    <button @click="duplicateClass(item)" :class="btn">Duplicar</button>
                                    <button @click="removeClass(item)" :class="btn + ' text-red-600'">Excluir</button>
                                </div>
                            </div>
                        </div>
                    </div>
                </section>
            </template>

            <!-- ===== PROFESSORES ===== -->
            <template v-else-if="tab === 'teachers'">
                <div class="flex justify-end">
                    <button @click="addTeacher" :class="btn">+ Adicionar professor(a)</button>
                </div>
                <div class="space-y-2">
                    <div v-for="(t, i) in data.teachers" :key="t.id" class="bg-white rounded-lg border border-stone-200 shadow-sm">
                        <div class="flex items-center gap-3 p-3 cursor-pointer" @click="toggle(t)">
                            <img v-if="t.image" :src="t.image" class="w-10 h-10 rounded-full object-cover" />
                            <div v-else class="w-10 h-10 rounded-full bg-stone-200"></div>
                            <div class="flex-1 min-w-0">
                                <p class="font-semibold truncate">{{ t.name || '(sem nome)' }}</p>
                                <p class="text-sm text-stone-500 truncate">{{ t.role }}</p>
                            </div>
                            <span class="text-xs text-stone-400">{{ data.schedule.filter(c => c.teacherId === t.id).length }} aula(s)</span>
                            <div class="flex gap-1" @click.stop>
                                <button @click="move(data.teachers, t, -1)" :disabled="i === 0" :class="btn" title="Subir">↑</button>
                                <button @click="move(data.teachers, t, 1)" :disabled="i === data.teachers.length - 1" :class="btn" title="Descer">↓</button>
                            </div>
                        </div>
                        <div v-if="openItem === t" class="border-t border-stone-200 p-4 grid gap-4 md:grid-cols-2">
                            <div>
                                <label :class="label">Nome</label>
                                <input v-model="t.name" :class="input" />
                            </div>
                            <div>
                                <label :class="label">Função</label>
                                <input v-model="t.role" :class="input" />
                            </div>
                            <div class="md:col-span-2">
                                <label :class="label">Bio curta (aparece no card)</label>
                                <textarea v-model="t.bio" rows="3" :class="input"></textarea>
                            </div>
                            <div class="md:col-span-2">
                                <label :class="label">Bio completa (aparece em "Ler mais")</label>
                                <textarea v-model="t.fullBio" rows="5" :class="input"></textarea>
                            </div>
                            <div class="md:col-span-2">
                                <label :class="label">URL da foto</label>
                                <input v-model="t.image" :class="input" placeholder="https://raw.githubusercontent.com/DistopiaTunes/cotelier/refs/heads/main/src/assets/img/profs/nome.jpg" />
                            </div>
                            <div>
                                <label :class="label">Link do Instagram</label>
                                <input v-model="t.instagram" @blur="syncInstagramLabel(t)" :class="input" placeholder="https://instagram.com/usuario" />
                            </div>
                            <div>
                                <label :class="label">Texto do Instagram</label>
                                <input v-model="t.instagramLabel" :class="input" placeholder="@usuario" />
                            </div>
                            <div class="md:col-span-2 flex justify-end">
                                <button @click="removeTeacher(t)" :class="btn + ' text-red-600'">Excluir</button>
                            </div>
                        </div>
                    </div>
                </div>
            </template>

            <!-- ===== PINTURA EM TELA ===== -->
            <template v-else-if="tab === 'pintura'">
                <p class="text-sm text-stone-600">Turmas exibidas na página <RouterLink to="/pintura-em-tela" target="_blank" class="underline">/pintura-em-tela</RouterLink>.</p>
                <div class="bg-white rounded-lg border border-stone-200 shadow-sm divide-y divide-stone-200">
                    <div v-for="(h, i) in data.pinturaEmTela" :key="i" class="p-3 grid gap-2 md:grid-cols-[1fr_1fr_1fr_auto] items-end">
                        <div>
                            <label :class="label">Dia</label>
                            <select v-model="h.dia" :class="input">
                                <option v-for="d in WEEKDAYS" :key="d">{{ d }}</option>
                            </select>
                        </div>
                        <div>
                            <label :class="label">Horário</label>
                            <input v-model="h.faixa" :class="input" placeholder="14h às 15h30" />
                        </div>
                        <div>
                            <label :class="label">Público</label>
                            <input v-model="h.publico" :class="input" placeholder="A partir de 12 anos" />
                        </div>
                        <div class="flex gap-1">
                            <button @click="move(data.pinturaEmTela, h, -1)" :disabled="i === 0" :class="btn">↑</button>
                            <button @click="move(data.pinturaEmTela, h, 1)" :disabled="i === data.pinturaEmTela.length - 1" :class="btn">↓</button>
                            <button @click="data.pinturaEmTela.splice(i, 1)" :class="btn + ' text-red-600'">✕</button>
                        </div>
                    </div>
                </div>
                <button @click="addPintura" :class="btn">+ Adicionar turma</button>
            </template>

            <!-- ===== CONFIGURAÇÕES ===== -->
            <template v-else-if="tab === 'config'">
                <div class="bg-white rounded-lg border border-stone-200 shadow-sm p-4 max-w-md">
                    <label :class="label">Número do WhatsApp (só números, com 55 + DDD)</label>
                    <input v-model="data.whatsappNumber" :class="input" />
                    <p class="text-xs text-stone-500 mt-1">Usado nos botões "Agende uma aula experimental" dos horários.</p>
                </div>
                <div class="bg-white rounded-lg border border-stone-200 shadow-sm p-4 max-w-md space-y-2">
                    <p class="text-sm">Backup: baixe o arquivo <code>site.json</code> com o conteúdo atual do painel.</p>
                    <button @click="downloadJson" :class="btn">Baixar JSON</button>
                </div>
            </template>
        </main>

        <!-- Barra de salvar -->
        <div class="fixed bottom-0 inset-x-0 bg-white border-t border-stone-200 shadow-lg z-30">
            <div class="max-w-5xl mx-auto px-4 py-3 flex flex-wrap items-center gap-3">
                <div class="flex-1 text-sm min-w-[200px]">
                    <p v-if="copyNotice" class="text-blue-700">{{ copyNotice }}</p>
                    <p v-else-if="error" class="text-red-600">{{ error }}</p>
                    <p v-else-if="success" class="text-green-700">
                        Publicado! O site será atualizado em cerca de 1 minuto.
                        <a v-if="success.commit" :href="success.commit" target="_blank" class="underline">ver commit</a>
                    </p>
                    <p v-else-if="dirty" class="text-amber-700">Você tem alterações não salvas.</p>
                    <p v-else class="text-stone-500">Tudo salvo.</p>
                </div>
                <button @click="load" :disabled="loading || saving" :class="btn" title="Busca a versão mais recente do GitHub">
                    {{ loading ? 'Carregando…' : 'Recarregar' }}
                </button>
                <button @click="discard" :disabled="!dirty || saving" :class="btn">Descartar</button>
                <button @click="save" :disabled="!dirty || saving" class="px-4 py-1.5 rounded text-sm bg-green-600 text-white hover:bg-green-700 disabled:opacity-40">
                    {{ saving ? 'Publicando…' : 'Salvar e publicar' }}
                </button>
            </div>
        </div>
    </div>
</div>
</template>
