// Função serverless da Vercel usada pelo painel /admin.
//
// GET  /api/content  -> devolve o site.json atual do GitHub + sha
// PUT  /api/content  -> { data, sha } grava o site.json com um commit no GitHub,
//                       o que dispara um novo deploy automático na Vercel.
//
// Variáveis de ambiente (Vercel > Project > Settings > Environment Variables):
//   ADMIN_PASSWORD  senha do painel
//   GITHUB_TOKEN    token fine-grained com permissão "Contents: Read and write" só neste repositório
//   GITHUB_REPO     opcional, padrão "DistopiaTunes/cotelier"
//   GITHUB_BRANCH   opcional, padrão "main"

import crypto from 'node:crypto';

const FILE_PATH = 'src/data/site.json';
const MAX_BYTES = 512 * 1024;

const repo = () => process.env.GITHUB_REPO || 'DistopiaTunes/cotelier';
const branch = () => process.env.GITHUB_BRANCH || 'main';

function passwordOk(given) {
    const expected = process.env.ADMIN_PASSWORD;
    if (!expected || typeof given !== 'string') return false;
    const a = crypto.createHash('sha256').update(given).digest();
    const b = crypto.createHash('sha256').update(expected).digest();
    return crypto.timingSafeEqual(a, b);
}

async function github(path, init = {}) {
    const res = await fetch(`https://api.github.com/repos/${repo()}${path}`, {
        ...init,
        headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
            'X-GitHub-Api-Version': '2022-11-28',
            'User-Agent': 'cotelier-admin',
            ...(init.headers || {}),
        },
    });
    const body = await res.json().catch(() => ({}));
    return { status: res.status, body };
}

function validate(data) {
    if (!data || typeof data !== 'object') return 'Dados inválidos.';
    if (typeof data.whatsappNumber !== 'string' || !/^\d{10,15}$/.test(data.whatsappNumber)) {
        return 'Número de WhatsApp inválido (use só números, com DDI e DDD).';
    }
    for (const key of ['teachers', 'schedule', 'pinturaEmTela']) {
        if (!Array.isArray(data[key])) return `Campo "${key}" ausente.`;
    }
    const ids = new Set();
    for (const t of data.teachers) {
        if (!Number.isInteger(t.id) || !t.name) return 'Todo professor precisa de id e nome.';
        if (ids.has(t.id)) return `Id de professor repetido: ${t.id}.`;
        ids.add(t.id);
    }
    for (const c of data.schedule) {
        if (!c.title || !c.day) return 'Toda aula precisa de título e dia.';
    }
    return null;
}

export default async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');

    if (!process.env.ADMIN_PASSWORD || !process.env.GITHUB_TOKEN) {
        return res.status(500).json({ error: 'Servidor sem ADMIN_PASSWORD/GITHUB_TOKEN configurados na Vercel.' });
    }

    if (!passwordOk(req.headers['x-admin-password'])) {
        await new Promise((r) => setTimeout(r, 1000)); // atrasa tentativas de força bruta
        return res.status(401).json({ error: 'Senha incorreta.' });
    }

    const url = `/contents/${FILE_PATH}`;

    if (req.method === 'GET') {
        const { status, body } = await github(`${url}?ref=${encodeURIComponent(branch())}`);
        if (status !== 200) return res.status(502).json({ error: `GitHub respondeu ${status}: ${body.message || ''}` });
        const data = JSON.parse(Buffer.from(body.content, 'base64').toString('utf8'));
        return res.status(200).json({ data, sha: body.sha });
    }

    if (req.method === 'PUT') {
        const { data, sha } = req.body || {};
        const error = validate(data);
        if (error) return res.status(400).json({ error });

        const text = JSON.stringify(data, null, 2) + '\n';
        if (Buffer.byteLength(text) > MAX_BYTES) return res.status(400).json({ error: 'Arquivo grande demais.' });

        const { status, body } = await github(url, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message: 'update - professores e horários via painel admin',
                content: Buffer.from(text, 'utf8').toString('base64'),
                sha,
                branch: branch(),
            }),
        });

        if (status === 409 || status === 422) {
            return res.status(409).json({ error: 'O arquivo foi alterado por outra pessoa desde que você abriu o painel. Recarregue os dados e refaça a alteração.' });
        }
        if (status !== 200 && status !== 201) {
            return res.status(502).json({ error: `GitHub respondeu ${status}: ${body.message || ''}` });
        }
        return res.status(200).json({ sha: body.content.sha, commit: body.commit.html_url });
    }

    res.setHeader('Allow', 'GET, PUT');
    return res.status(405).json({ error: 'Método não permitido.' });
}
