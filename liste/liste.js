'use strict';
// Liste partagée par un lien, en lecture seule. La clé est publique (elle est aussi dans l'app) :
// la base ne renvoie que la liste du lien, sans aucune donnée privée.
const API = 'https://yzndruternnnxmhnrgaq.supabase.co';
const CLE = 'sb_publishable_5jEl6Nw_Z4fXjQFEx151HQ_0s8BXjp0';
const FR = /^fr/i.test(navigator.language || 'fr');
const PAS = 120;

const de = p => (/^[aeiouyàâäéèêëîïôöùûü]/i.test(p) ? `d’${p}` : `de ${p}`);
const T = FR ? {
  souhaits: p => `La liste de souhaits ${de(p)}`, bibliotheque: p => `La bibliothèque ${de(p)}`,
  nombre: n => `${n.toLocaleString('fr-FR')} livre${n > 1 ? 's' : ''}`,
  chercher: 'Chercher un titre, un auteur, une série', trier: 'Trier', recents: 'Ajoutés récemment', titre: 'Par titre', auteur: 'Par auteur',
  tome: n => `Tome ${n}`, sortie: d => `Sortie le ${d}`, etoiles: n => `${n} étoiles sur 5`,
  statuts: {toRead: 'À lire', reading: 'En cours', done: 'Lu'}, plus: 'Afficher la suite', chezBoutique: (b, t) => `Chercher « ${t} » chez ${b}`,
  aucun: 'Aucun livre ne correspond.', vide: 'Cette liste est vide pour le moment.',
  fini: 'Ce lien n\'est plus partagé, ou il est incomplet. Demande un nouveau lien à la personne qui te l\'a envoyé.',
  panne: 'Impossible de charger la liste. Vérifie ta connexion, puis recharge la page.', encore: 'Réessayer',
  mention: 'Certains liens vers les boutiques peuvent être affiliés : Biblioza touche alors une petite commission, sans surcoût pour toi.',
  conf: 'Confidentialité', signaler: 'Signaler cette liste', trop: 'Trop d\'ouvertures depuis cette connexion. Réessaie dans une heure.', chargement: 'Chargement…',
} : {
  souhaits: p => `${p}’s wish list`, bibliotheque: p => `${p}’s library`,
  nombre: n => `${n.toLocaleString()} book${n === 1 ? '' : 's'}`,
  chercher: 'Search a title, an author, a series', trier: 'Sort', recents: 'Recently added', titre: 'By title', auteur: 'By author',
  tome: n => `Volume ${n}`, sortie: d => `Out on ${d}`, etoiles: n => `${n} stars out of 5`,
  statuts: {toRead: 'To read', reading: 'Reading', done: 'Read'}, plus: 'Show more', chezBoutique: (b, t) => `Search “${t}” at ${b}`,
  aucun: 'No matching book.', vide: 'This list is empty for now.',
  fini: 'This link is no longer shared, or it is incomplete. Ask the person who sent it for a new one.',
  panne: 'The list could not be loaded. Check your connection, then reload the page.', encore: 'Try again',
  mention: 'Some shop links may be affiliate links: Biblioza then earns a small commission, at no extra cost to you.',
  conf: 'Privacy', signaler: 'Report this list', trop: 'Too many visits from this connection. Try again in an hour.', chargement: 'Loading…',
};
// Mêmes boutiques et mêmes adresses que dans l'app (lib/shop/shops.dart).
const BOUTIQUES = FR ? [
  ['Fnac', 'https://www.fnac.com/SearchResult/ResultList.aspx?Search='],
  ['Cultura', 'https://www.cultura.com/search/results?search_query='],
  ['AbeBooks', 'https://www.abebooks.fr/servlet/SearchResults?kn='],
] : [['AbeBooks', 'https://www.abebooks.com/servlet/SearchResults?kn=']];

const page = document.getElementById('page');
document.documentElement.lang = FR ? 'fr' : 'en';
document.getElementById('conf').textContent = T.conf;
document.getElementById('signaler').textContent = T.signaler;

/** Élément HTML ; les textes passent toujours par textContent, jamais interprétés. */
function el(tag, props = {}, ...enfants) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e) e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...enfants.flat().filter(x => x !== null && x !== undefined && x !== false));
  return e;
}
const sansAccent = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const teinte = n => '#' + ((Number(n) >>> 0) & 0xffffff).toString(16).padStart(6, '0');
const message = (...m) => page.replaceChildren(el('div', {className: 'vide'}, ...m));

function carte(b, souhaits) {
  const nom = b.titre || b.serie || '';
  const couv = el('div', {className: 'couv', ariaHidden: 'true'}, el('span', {}, nom));
  couv.style.background = b.couleur === undefined ? '#6b4a2f' : teinte(b.couleur);
  couv.style.color = b.encre === undefined ? '#fff8ee' : teinte(b.encre);
  if (b.image) {
    const img = el('img', {alt: '', loading: 'lazy', decoding: 'async', referrerPolicy: 'no-referrer'});
    img.addEventListener('error', () => img.remove());
    // Image vide d'un catalogue (1 x 1) : la couverture dessinée reste visible.
    img.addEventListener('load', () => { if (img.naturalWidth < 20) img.remove(); });
    img.src = b.image;
    couv.append(img);
  }
  const serie = [b.serie && b.serie !== nom ? b.serie : null, b.tome === undefined ? null : T.tome(b.tome)].filter(Boolean).join(' · ');
  const sortie = b.sortie && new Date(b.sortie + 'T12:00:00');
  // Sans ISBN (souhait ajouté depuis une série) : titre, tome s'il manque au titre, et auteur.
  const tome = b.tome !== undefined && b.serie && (nom === b.serie || !b.titre) ? b.tome : '';
  const cherche = b.isbn || [nom, tome, (b.auteur || '').split(',')[0]].filter(x => x !== '').join(' ').trim();
  const note = Math.min(5, Math.max(0, Math.round(b.note || 0)));
  return el('li', {}, couv, el('h2', {}, nom),
    serie && el('p', {}, serie), b.auteur && el('p', {}, b.auteur),
    sortie && sortie > new Date() && el('p', {}, T.sortie(sortie.toLocaleDateString(FR ? 'fr-FR' : undefined))),
    b.statut && T.statuts[b.statut] && el('p', {}, T.statuts[b.statut]),
    note > 0 && el('p', {className: 'etoiles', role: 'img', ariaLabel: T.etoiles(note)}, '★'.repeat(note) + '☆'.repeat(5 - note)),
    souhaits && cherche && el('div', {className: 'acheter'}, BOUTIQUES.map(([n, u]) =>
      el('a', {href: u + encodeURIComponent(cherche), target: '_blank', rel: 'noopener noreferrer nofollow sponsored', ariaLabel: T.chezBoutique(n, nom)}, n))));
}

function afficher(d) {
  const souhaits = d.genre === 'souhaits';
  const titre = T[souhaits ? 'souhaits' : 'bibliotheque'](d.pseudo);
  document.title = `${titre} – Biblioza`;
  document.getElementById('mention').textContent = souhaits ? T.mention : '';
  const livres = d.livres.map(b => ({...b, cle: sansAccent([b.titre, b.auteur, b.serie, b.isbn].filter(Boolean).join(' '))}));
  const compte = el('p', {className: 'd', role: 'status'}, T.nombre(d.total));
  if (!livres.length) { page.replaceChildren(el('h1', {}, titre), el('p', {className: 'vide'}, T.vide)); return; }
  const liste = el('ul'), rien = el('p', {className: 'vide', hidden: true}, T.aucun);
  const plus = el('button', {className: 'plus', type: 'button', onclick: () => suite()}, T.plus);
  let choix = livres, vus = 0;
  function suite() {
    liste.append(...choix.slice(vus, vus + PAS).map(b => carte(b, souhaits)));
    vus += PAS;
    plus.hidden = vus >= choix.length;
  }
  function refaire() {
    const mots = sansAccent(champ.value).split(/\s+/).filter(Boolean);
    choix = livres.filter(b => mots.every(m => b.cle.includes(m)));
    if (tri.value !== 'recents') {
      const c = b => (tri.value === 'auteur' ? b.auteur || '\uffff' : b.serie || b.titre || '');
      choix.sort((a, b) => c(a).localeCompare(c(b)) || (a.serie || '').localeCompare(b.serie || '') || (a.tome ?? 0) - (b.tome ?? 0));
    }
    compte.textContent = T.nombre(mots.length ? choix.length : d.total);
    rien.hidden = choix.length > 0;
    liste.replaceChildren();
    vus = 0;
    suite();
  }
  const champ = el('input', {type: 'search', placeholder: T.chercher, ariaLabel: T.chercher, oninput: refaire});
  const tri = el('select', {ariaLabel: T.trier, onchange: refaire},
    ['recents', 'titre', 'auteur'].map(v => el('option', {value: v}, T[v])));
  page.replaceChildren(el('h1', {}, titre), compte, el('div', {className: 'outils'}, champ, tri), liste, rien, plus);
  suite();
}

async function charger() {
  document.title = 'Biblioza';
  document.getElementById('mention').textContent = '';
  const jeton = location.hash.slice(1);
  if (!/^[0-9a-f]{32}$/.test(jeton)) { message(T.fini); return; }
  message(T.chargement);
  try {
    const r = await fetch(`${API}/rest/v1/rpc/voir_partage`, {
      method: 'POST', headers: {apikey: CLE, 'Content-Type': 'application/json'}, body: JSON.stringify({p_jeton: jeton})});
    if (r.status === 429) { message(T.trop); return; }
    if (!r.ok) throw new Error(String(r.status));
    const d = await r.json();
    d ? afficher(d) : message(T.fini);
  } catch {
    message(el('p', {}, T.panne), el('button', {className: 'plus', type: 'button', onclick: charger}, T.encore));
  }
}
addEventListener('hashchange', charger);
charger();
