import site from './site.json';

export const WEEKDAYS = [
    'Segunda-feira',
    'Terça-feira',
    'Quarta-feira',
    'Quinta-feira',
    'Sexta-feira',
    'Sábado',
    'Domingo',
];

export const DEFAULT_BUTTON_LABEL = 'Agende uma aula experimental';

/** Mapa { id: professor } para buscas como teachersById[5]. */
export function mapTeachers(teachers) {
    return Object.fromEntries(teachers.map((t) => [t.id, t]));
}

/**
 * Agrupa as aulas por dia da semana, na ordem de WEEKDAYS,
 * mantendo a ordem em que aparecem dentro de cada dia.
 */
export function groupByDay(classes) {
    return WEEKDAYS.map((day) => ({
        day,
        classes: classes.filter((c) => c.day === day),
    })).filter((g) => g.classes.length > 0);
}

/**
 * Converte o texto de horário em linhas e trechos.
 * Cada quebra de linha vira um parágrafo; o texto entre *asteriscos* é destacado.
 * Ex.: "Terças das *14h às 15h*" -> [[{text:'Terças das ',bold:false},{text:'14h às 15h',bold:true}]]
 */
export function parseSchedule(text = '') {
    return text
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) =>
            line
                .split('*')
                .map((part, i) => ({ text: part, bold: i % 2 === 1 }))
                .filter((p) => p.text)
        );
}

export function whatsappLink(number, message = '') {
    return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}

export const siteData = site;
export const teachersById = mapTeachers(site.teachers);
