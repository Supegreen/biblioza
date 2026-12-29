'use strict';
// Espace partenaires de Biblioza. La clé ci-dessous est publique (elle est aussi dans l'app) :
// les droits sont contrôlés par la base, jamais par cette page.
const API = 'https://yzndruternnnxmhnrgaq.supabase.co';
const CLE = 'sb_publishable_5jEl6Nw_Z4fXjQFEx151HQ_0s8BXjp0';
const RETOUR = location.origin + location.pathname;

const $ = id => document.getElementById(id);
const page = $('page'), fenetre = $('fenetre');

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
const euros = n => Number(n).toLocaleString('fr-FR', {style: 'currency', currency: 'EUR'});
const jour = s => new Date(s + 'T12:00:00').toLocaleDateString('fr-FR');
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const TYPES = {achat: 'Achat', abonnement: 'Abonnement', renouvellement: 'Renouvellement'};
const ETATS = {en_attente: 'En attente', a_payer: 'À payer', payee: 'Payée', annulee: 'Remboursée', a_deduire: 'À déduire'};

// ------------------------------------------------------------ session (le temps de l'onglet)

let session = JSON.parse(sessionStorage.getItem('session') || 'null');
function garder(s) {
  session = s && {acces: s.access_token, suite: s.refresh_token, fin: Date.now() + (s.expires_in - 60) * 1000};
  session ? sessionStorage.setItem('session', JSON.stringify(session)) : sessionStorage.removeItem('session');
}
class Deconnecte extends Error {}

const b64 = octets => btoa(String.fromCharCode(...octets)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function connecter() {
  const secret = b64(crypto.getRandomValues(new Uint8Array(48)));
  sessionStorage.setItem('secret', secret);
  const defi = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret))));
  location.assign(`${API}/auth/v1/authorize?` + new URLSearchParams({
    provider: 'google', redirect_to: RETOUR, code_challenge: defi, code_challenge_method: 's256', prompt: 'select_account'}));
}

async function jeton(type, corps) {
  const r = await fetch(`${API}/auth/v1/token?grant_type=${type}`, {
    method: 'POST', headers: {apikey: CLE, 'Content-Type': 'application/json'}, body: JSON.stringify(corps)});
  if (r.status >= 500) throw new Error('Service momentanément indisponible.');
  if (!r.ok) { garder(null); throw new Deconnecte(); }
  garder(await r.json());
}

let renouvellement = null; // un jeton de renouvellement ne sert qu'une fois
async function appel(fonction, corps = {}) {
  if (!session) throw new Deconnecte();
  if (Date.now() > session.fin) {
    renouvellement ??= jeton('refresh_token', {refresh_token: session.suite}).finally(() => { renouvellement = null; });
    await renouvellement;
  }
  const r = await fetch(`${API}/rest/v1/rpc/${fonction}`, {
    method: 'POST', headers: {apikey: CLE, Authorization: `Bearer ${session.acces}`, 'Content-Type': 'application/json'},
    body: JSON.stringify(corps)});
  if (r.status === 401) { garder(null); throw new Deconnecte(); }
  const texte = await r.text();
  const rep = texte ? JSON.parse(texte) : null;
  if (!r.ok) throw new Error(messageErreur(rep));
  return rep;
}

function messageErreur(e) {
  if (e?.code === '23505') return /email/.test(e.message) ? 'Cette adresse est déjà utilisée par un influenceur.' : 'Ce code existe déjà.';
  if (e?.code === '23514') return /code/.test(e.message) ? 'Code refusé : 3 à 20 lettres sans accent ou chiffres.' : 'Une valeur saisie est refusée. Vérifiez les champs.';
  if (e?.code === '42501') return 'Accès refusé.';
  return e?.code === 'P0001' ? `${e.message[0].toUpperCase()}${e.message.slice(1)}.` : 'Une erreur est survenue. Réessayez.';
}

// ------------------------------------------------------------ écrans

function accueil(message) {
  $('sortir').hidden = true;
  page.replaceChildren(el('div', {className: 'carte entree'},
    el('h2', {}, 'Suivre vos ventes'),
    el('p', {}, 'Connectez-vous avec l\'adresse Google à laquelle Biblioza vous a invité.'),
    message && el('p', {className: 'erreur'}, message),
    el('button', {className: 'fort', onclick: connecter}, 'Continuer avec Google')));
}

function echec(e) {
  if (e instanceof Deconnecte) return accueil();
  const m = e instanceof TypeError ? 'Pas de connexion au service. Vérifiez votre réseau.' : e.message;
  page.replaceChildren(el('p', {className: 'erreur'}, m), el('button', {onclick: demarrer}, 'Réessayer'));
}

let editeur = false, donnees = null, tous = [], ca = null, pas = 'mois';
const filtre = {periode: 'mois', du: '', au: '', influenceur: ''};

function bornes() {
  const n = new Date(), a = n.getFullYear(), m = n.getMonth();
  switch (filtre.periode) {
    case 'mois': return [iso(new Date(a, m, 1)), iso(n)];
    case 'dernier': return [iso(new Date(a, m - 1, 1)), iso(new Date(a, m, 0))];
    case 'annee': return [iso(new Date(a, 0, 1)), iso(n)];
    case 'choix': return [filtre.du || null, filtre.au || null];
    default: return [null, null];
  }
}

let demande = 0;
async function charger() {
  const n = ++demande, [p_du, p_au] = bornes();
  try {
    const p_influenceur = filtre.influenceur ? Number(filtre.influenceur) : null;
    const [d, c] = await Promise.all([appel('portail_donnees', {p_du, p_au, p_influenceur}), appel('portail_ca', {p_pas: pas, p_influenceur})]);
    if (n !== demande) return; // un filtre plus récent a été choisi
    donnees = d;
    ca = c;
    if (!filtre.influenceur) tous = d.influenceurs.map(i => ({id: i.id, nom: i.nom}));
    tableau();
  } catch (e) { if (n === demande) echec(e); }
}

const somme = champ => donnees.influenceurs.reduce((t, i) => t + Number(i[champ]), 0);
const tuile = (valeur, texte) => el('div', {className: 'tuile'}, el('b', {}, String(valeur)), el('span', {}, texte));
const option = (v, t, choisi) => el('option', {value: v, selected: v === choisi}, t);

function filtres() {
  const change = champ => e => { filtre[champ] = e.target.value; charger(); };
  return el('div', {className: 'barre'},
    editeur && el('label', {}, 'Influenceur', el('select', {onchange: change('influenceur')},
      option('', 'Tous', filtre.influenceur), tous.map(i => option(String(i.id), i.nom, filtre.influenceur)))),
    el('label', {}, 'Période', el('select', {onchange: change('periode')},
      [['mois', 'Ce mois-ci'], ['dernier', 'Le mois dernier'], ['annee', 'Cette année'], ['tout', 'Depuis le début'], ['choix', 'Dates au choix']]
        .map(([v, t]) => option(v, t, filtre.periode)))),
    filtre.periode === 'choix' && [
      el('label', {}, 'Du', el('input', {type: 'date', value: filtre.du, onchange: change('du')})),
      el('label', {}, 'Au', el('input', {type: 'date', value: filtre.au, onchange: change('au')}))],
    el('button', {className: 'pousse', disabled: !donnees.ventes.length, onclick: exporter}, 'Exporter les ventes'),
    editeur && el('button', {className: 'fort', onclick: () => nouveau()}, 'Ajouter un influenceur'));
}

function tableau() {
  $('sortir').hidden = false;
  const sc = donnees.sans_code;
  const ventes = somme('achats') + somme('abonnements') + somme('renouvellements');
  page.replaceChildren(...[
    filtres(),
    el('div', {className: 'tuiles'},
      tuile(somme('inscriptions'), 'inscriptions avec un code'),
      tuile(somme('achats'), 'achats'),
      tuile(somme('abonnements'), 'nouveaux abonnements'),
      tuile(somme('renouvellements'), 'renouvellements'),
      tuile(somme('remboursements'), 'remboursements'),
      tuile(euros(somme('commission')), 'commissions de la période'),
      tuile(euros(somme('a_payer')), 'à payer, toutes périodes'),
      sc && tuile(`${ventes + sc.ventes}`, `ventes au total, dont ${sc.ventes} sans code`),
      sc && tuile(euros(somme('net') + Number(sc.net)), 'encaissé net au total')),
    el('p', {className: 'vide'}, 'Une commission reste en attente 30 jours, le temps des remboursements. Les montants sont calculés hors TVA et hors frais de la boutique.'),
    el('section', {id: 'ca'}),
    el('h2', {}, editeur ? 'Influenceurs' : 'Votre code'),
    donnees.influenceurs.length ? donnees.influenceurs.map(carte) : el('p', {className: 'vide'}, 'Aucun influenceur pour l\'instant.'),
    el('h2', {}, 'Ventes'), tableVentes(),
    el('h2', {}, 'Paiements'), tablePaiements()].flat());
  dessinerCa();
}

// ------------------------------------------------------------ chiffre d'affaires

const PAS = {
  jour: {bouton: 'Jour', fenetre: '30 derniers jours', long: {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'}, court: {day: 'numeric', month: 'short'}},
  semaine: {bouton: 'Semaine', fenetre: '12 dernières semaines', avant: 'Semaine du ', long: {day: 'numeric', month: 'long', year: 'numeric'}, court: {day: 'numeric', month: 'short'}},
  mois: {bouton: 'Mois', fenetre: '12 derniers mois', long: {month: 'long', year: 'numeric'}, court: {month: 'short'}},
  annee: {bouton: 'Année', fenetre: '5 dernières années', long: {year: 'numeric'}, court: {year: 'numeric'}},
};
const libelle = (d, forme) => (forme === 'long' && PAS[pas].avant || '') + new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', PAS[pas][forme]);
const total = t => t.reduce((a, b) => a + Number(b), 0);
const nomSerie = s => s.id === null ? 'Sans code' : s.nom;

function svg(tag, attrs, ...enfants) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...enfants);
  return e;
}

/** Maximum d'axe rond (1, 2, 2,5 ou 5 × 10ⁿ par graduation). */
function echelle(max, graduations) {
  const brut = max / graduations, p = 10 ** Math.floor(Math.log10(brut));
  const pasAxe = [1, 2, 2.5, 5, 10].map(m => m * p).find(v => v >= brut * 0.9999);
  return {pasAxe, haut: pasAxe * graduations};
}

const bulle = el('div', {className: 'bulle', hidden: true, role: 'status'});
document.body.append(bulle);
addEventListener('scroll', () => { bulle.hidden = true; document.activeElement?.montrer?.(); }, true);

/** Colonnes dans le temps. [max] : échelle commune à plusieurs graphiques. */
function colonnes(boite, titre, net, ventes, max, hauteur) {
  const L = Math.max(boite.clientWidth, 200), gauche = 58, bas = 24, haut = 10, plan = hauteur - bas - haut;
  const grad = hauteur > 200 ? 4 : 2, {pasAxe, haut: sommet} = echelle(max, grad);
  const n = net.length, place = (L - gauche - 4) / n, large = Math.min(36, Math.max(3, place - Math.max(2, place * 0.3)));
  const y = v => haut + plan * (1 - v / sommet);
  const g = svg('svg', {width: L, height: hauteur, role: 'group', 'aria-label': `${titre}, ${PAS[pas].fenetre}, total ${euros(total(net))}`});
  for (let i = 0; i <= grad; i++) {
    const v = pasAxe * i;
    g.append(svg('line', {x1: gauche, x2: L, y1: y(v), y2: y(v), class: i ? 'grille' : 'base'}),
      svg('text', {x: gauche - 8, y: y(v) + 4, 'text-anchor': 'end'}, v.toLocaleString('fr-FR', {maximumFractionDigits: 2}) + ' €'));
  }
  const unSur = Math.ceil(n / Math.max(1, Math.floor((L - gauche) / 58)));
  net.forEach((valeur, i) => {
    const v = Number(valeur), x = gauche + place * i + (place - large) / 2, h = plan * v / sommet, r = Math.min(4, large / 2, h);
    const nom = libelle(ca.periodes[i], 'long');
    const zone = svg('rect', {x: gauche + place * i, y: haut, width: place, height: plan, class: 'zone', tabindex: v > 0 ? 0 : -1, role: 'img',
      'aria-label': `${nom} : ${euros(v)}, ${ventes[i]} vente(s)`});
    const col = svg('path', {class: 'colonne', d: h > 0 ? `M${x} ${y(0)}V${y(v) + r}q0 ${-r} ${r} ${-r}h${large - 2 * r}q${r} 0 ${r} ${r}V${y(0)}Z` : ''});
    const montrer = () => {
      bulle.replaceChildren(el('b', {}, euros(v)), el('span', {}, `${ventes[i]} vente${ventes[i] > 1 ? 's' : ''}`), el('span', {}, nom));
      bulle.hidden = false;
      const z = zone.getBoundingClientRect(), b = bulle.getBoundingClientRect();
      bulle.style.left = Math.min(innerWidth - b.width - 8, Math.max(8, z.left + z.width / 2 - b.width / 2)) + 'px';
      bulle.style.top = Math.max(8, z.top + (y(v) - haut) - b.height - 8) + 'px';
      col.classList.add('vive');
    };
    zone.montrer = montrer; // colonne choisie au clavier : la bulle suit le défilement
    const cacher = () => { bulle.hidden = true; col.classList.remove('vive'); };
    for (const [e, f] of [['pointerenter', montrer], ['pointerdown', montrer], ['focus', montrer], ['pointerleave', cacher], ['blur', cacher]]) zone.addEventListener(e, f);
    g.append(col, zone);
    if ((n - 1 - i) % unSur === 0) {
      const centre = gauche + place * (i + 0.5), bord = centre + 26 > L; // dernière date : jamais coupée
      g.append(svg('text', {x: bord ? L - 1 : centre, y: hauteur - 6, 'text-anchor': bord ? 'end' : 'middle'}, libelle(ca.periodes[i], 'court')));
    }
  });
  boite.replaceChildren(g);
}

async function changerPas(p) {
  pas = p;
  const n = ++demande;
  try {
    const c = await appel('portail_ca', {p_pas: p, p_influenceur: filtre.influenceur ? Number(filtre.influenceur) : null});
    if (n !== demande) return;
    ca = c;
    dessinerCa();
    document.querySelector('#ca [aria-pressed=true]').focus();
  } catch (e) { if (n === demande) echec(e); }
}

function dessinerCa() {
  const zone = $('ca');
  if (!zone || !ca) return;
  bulle.hidden = true;
  const net = ca.periodes.map((_, i) => total(ca.series.map(s => s.net[i])));
  const ventes = ca.periodes.map((_, i) => total(ca.series.map(s => s.ventes[i])));
  const somme = total(net);
  const seul = filtre.influenceur ? tous.find(i => String(i.id) === filtre.influenceur)?.nom : null;
  const ouvert = zone.querySelector('details')?.open ?? false;
  const boite = el('div', {className: 'graphe'});
  zone.replaceChildren(
    el('h2', {}, seul ? `Chiffre d'affaires de ${seul}` : editeur ? 'Chiffre d\'affaires global' : 'Chiffre d\'affaires avec votre code'),
    el('div', {className: 'pas', role: 'group', ariaLabel: 'Regrouper par'}, Object.entries(PAS).map(([k, v]) =>
      el('button', {type: 'button', ariaPressed: String(k === pas), onclick: () => changerPas(k)}, v.bouton))),
    el('div', {className: 'carte'}, el('p', {className: 'gros'}, el('b', {}, euros(somme)),
      ` ${total(ventes)} vente${total(ventes) > 1 ? 's' : ''} · ${PAS[pas].fenetre}`), boite));
  if (somme <= 0) {
    boite.replaceChildren(el('p', {className: 'vide'}, 'Aucune vente sur cette période. Le graphique se remplira avec les premières ventes.'));
    return;
  }
  colonnes(boite, 'Chiffre d\'affaires', net, ventes, Math.max(...net), 260);

  const series = ca.series.map(s => ({...s, somme: total(s.net)})).sort((a, b) => b.somme - a.somme);
  if (editeur && !seul) {
    const avec = series.filter(s => s.somme > 0), sans = series.filter(s => s.somme <= 0 && s.id !== null);
    const max = Math.max(...avec.slice(0, 12).flatMap(s => s.net.map(Number)));
    const grille = el('div', {className: 'petits'});
    zone.append(el('h2', {}, 'Chiffre d\'affaires par influenceur'),
      el('p', {className: 'vide'}, 'Même échelle pour tous, du plus élevé au plus faible.'), grille);
    for (const s of avec.slice(0, 12)) {
      const b = el('div', {className: 'graphe'});
      grille.append(el('div', {className: 'carte'}, el('h3', {}, nomSerie(s)),
        el('p', {}, `${euros(s.somme)} · ${(s.somme / somme * 100).toLocaleString('fr-FR', {maximumFractionDigits: 1})} % du total · ${total(s.ventes)} vente(s)`), b));
      colonnes(b, nomSerie(s), s.net, s.ventes, max, 150);
    }
    if (avec.length > 12) zone.append(el('p', {className: 'vide'}, `${avec.length - 12} autre(s) dans le tableau ci-dessous.`));
    if (sans.length) zone.append(el('p', {className: 'vide'}, `Sans vente sur la période : ${sans.map(nomSerie).join(', ')}.`));
  }
  const cols = series.length > 1 ? [...series, {id: 0, nom: 'Total', net}] : series;
  zone.append(el('details', {open: ouvert}, el('summary', {}, 'Voir les chiffres en tableau'),
    table([['Période'], ...cols.map(s => [nomSerie(s), 1])],
      ca.periodes.map((d, i) => el('tr', {}, td(libelle(d, 'long')), cols.map(s => td(euros(s.net[i]), 'n')))).reverse(), '')));
}

let largeur = innerWidth;
addEventListener('resize', () => { if (innerWidth !== largeur) { largeur = innerWidth; requestAnimationFrame(dessinerCa); } });

function carte(i) {
  return el('section', {className: 'carte'},
    el('h3', {}, i.nom, i.actif ? '' : ' (désactivé)'),
    editeur && el('p', {}, `${i.email} · ${i.connecte ? 'déjà connecté au portail' : 'pas encore connecté au portail'}`),
    el('p', {}, i.codes.map(c => [el('span', {className: c.actif ? 'code' : 'code off'}, c.code), ' ']).flat()),
    el('p', {}, `${Number(i.taux).toLocaleString('fr-FR')} % pendant ${i.duree_mois} mois · ${i.inscriptions} inscription(s) · `
      + `en attente ${euros(i.en_attente)} · à payer ${euros(i.a_payer)} · payé ${euros(i.payee)}`),
    editeur && el('div', {className: 'actions'},
      el('button', {className: 'fort', disabled: Number(i.a_payer) <= 0, onclick: () => payer(i)}, 'Marquer payé'),
      el('button', {onclick: () => modifier(i)}, 'Modifier'),
      el('button', {onclick: () => ajouterCode(i)}, 'Ajouter un code'),
      i.codes.map(c => el('button', {onclick: () => basculer(c)}, `${c.actif ? 'Couper' : 'Réactiver'} ${c.code}`))));
}

function table(titres, lignes, vide) {
  if (!lignes.length) return el('p', {className: 'vide'}, vide);
  return el('div', {className: 'table', tabIndex: 0}, el('table', {},
    el('thead', {}, el('tr', {}, titres.map(([t, n]) => el('th', {scope: 'col', className: n ? 'n' : ''}, t)))),
    el('tbody', {}, lignes)));
}
const td = (t, c = '') => el('td', {className: c}, t);

function tableVentes() {
  return el('div', {},
    donnees.ventes.length >= 2000 && el('p', {className: 'erreur'}, 'Liste limitée aux 2 000 ventes les plus récentes : réduisez la période.'),
    table([['Date'], ['Influenceur'], ['Code'], ['Type'], ['Net', 1], ['Commission', 1], ['État']],
      donnees.ventes.map(v => el('tr', {}, td(jour(v.date)), td(v.nom), td(v.code), td(TYPES[v.type]), td(euros(v.net), 'n'),
        td(euros(v.commission), 'n'), td(ETATS[v.etat], v.etat))),
      'Aucune vente sur cette période.'));
}
const tablePaiements = () => table([['Date'], ['Influenceur'], ['Montant', 1], ['Référence']],
  donnees.paiements.map(p => el('tr', {}, td(jour(p.date)), td(p.nom), td(euros(p.montant), 'n'), td(p.reference || ''))),
  'Aucun paiement pour l\'instant.');

/** CSV pour tableur. Un texte qui ressemble à une formule est neutralisé. */
function exporter() {
  const c = v => `"${String(v ?? '').replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
  const nb = v => Number(v).toFixed(2).replace('.', ',');
  const lignes = [['Date', 'Influenceur', 'Code', 'Type', 'Net EUR', 'Taux %', 'Commission EUR', 'Etat'].map(c),
    ...donnees.ventes.map(v => [c(v.date), c(v.nom), c(v.code), c(TYPES[v.type]), nb(v.net), nb(v.taux), nb(v.commission), c(ETATS[v.etat])])];
  const url = URL.createObjectURL(new Blob(['\ufeff' + lignes.map(l => l.join(';')).join('\r\n')], {type: 'text/csv'}));
  el('a', {href: url, download: `biblioza-ventes-${iso(new Date())}.csv`}).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ------------------------------------------------------------ actions de l'éditeur

/** Fenêtre de saisie. [champs] : [nom, libellé, attributs]. Reste ouverte si le serveur refuse. */
function saisir(titre, texte, champs, bouton, envoyer) {
  const entrees = Object.fromEntries(champs.map(([n, , a]) => [n, el('input', a)]));
  const erreur = el('p', {className: 'erreur', role: 'alert'});
  const ok = el('button', {className: 'fort', type: 'submit'}, bouton);
  const form = el('form', {onsubmit: async e => {
    e.preventDefault();
    ok.disabled = true; erreur.textContent = '';
    try {
      await envoyer(Object.fromEntries(Object.entries(entrees).map(([n, i]) => [n, i.type === 'checkbox' ? i.checked : i.value])));
      fenetre.close();
      await charger();
    } catch (x) {
      if (x instanceof Deconnecte) { fenetre.close(); return accueil('Votre session a expiré.'); }
      erreur.textContent = x instanceof TypeError ? 'Pas de connexion au service.' : x.message;
      ok.disabled = false;
    }
  }},
    el('h2', {}, titre), texte && el('p', {}, texte),
    champs.map(([n, libelle]) => el('label', {}, libelle, entrees[n])), erreur,
    el('div', {className: 'actions'}, el('button', {type: 'button', onclick: () => fenetre.close()}, 'Annuler'), ok));
  fenetre.replaceChildren(form);
  fenetre.showModal();
}

const NOM = v => ['nom', 'Nom affiché dans l\'app', {required: true, maxLength: 60, value: v}];
const TAUX = v => ['taux', 'Commission en % du montant net', {type: 'number', required: true, min: 0, max: 100, step: '0.01', value: v}];
const DUREE = v => ['duree', 'Durée en mois après le premier achat', {type: 'number', required: true, min: 1, max: 120, value: v}];
const CODE = ['code', 'Code (lettres sans accent et chiffres)', {required: true, maxLength: 24, autocapitalize: 'characters', autocomplete: 'off'}];
const EMAIL = v => ['email', 'Adresse Google pour se connecter au portail', {type: 'email', required: true, value: v}];

const nouveau = () => saisir('Ajouter un influenceur', 'Aucun e-mail n\'est envoyé : donnez-lui vous-même son code et l\'adresse de cette page.',
  [NOM(''), EMAIL(''), CODE, TAUX(''), DUREE(12)], 'Ajouter',
  v => appel('admin_creer_influenceur', {p_nom: v.nom, p_email: v.email, p_code: v.code, p_taux: Number(v.taux), p_duree_mois: Number(v.duree)}));

const modifier = i => saisir(`Modifier ${i.nom}`,
  'Le taux et la durée changent pour les ventes à venir. Désactiver coupe le portail, les nouvelles inscriptions et les nouvelles commissions.',
  [NOM(i.nom), EMAIL(i.email), TAUX(i.taux), DUREE(i.duree_mois), ['actif', 'Actif', {type: 'checkbox', checked: i.actif}]], 'Enregistrer',
  async v => {
    await appel('admin_modifier_influenceur', {p_id: i.id, p_nom: v.nom, p_taux: Number(v.taux), p_duree_mois: Number(v.duree), p_actif: v.actif});
    if (v.email.trim().toLowerCase() !== i.email) await appel('admin_changer_email', {p_id: i.id, p_email: v.email});
  });

const ajouterCode = i => saisir(`Nouveau code pour ${i.nom}`, null, [CODE], 'Ajouter',
  v => appel('admin_ajouter_code', {p_influenceur: i.id, p_code: v.code}));

const basculer = c => saisir(`${c.actif ? 'Couper' : 'Réactiver'} ${c.code} ?`,
  c.actif ? 'Plus personne ne pourra l\'utiliser. Les comptes déjà inscrits avec ce code restent comptés.' : 'Le code pourra de nouveau être utilisé.',
  [], c.actif ? 'Couper' : 'Réactiver', () => appel('admin_activer_code', {p_code: c.code, p_actif: !c.actif}));

const payer = i => saisir(`Marquer ${euros(i.a_payer)} payés à ${i.nom} ?`,
  'À faire après votre virement : cette page n\'envoie pas d\'argent.',
  [['reference', 'Référence du virement ou de la facture', {maxLength: 200}]], 'Marquer payé',
  v => appel('admin_marquer_paye', {p_influenceur: i.id, p_montant: Number(i.a_payer), p_reference: v.reference}));

// ------------------------------------------------------------ démarrage

$('sortir').addEventListener('click', () => {
  const s = session;
  garder(null);
  accueil();
  if (s) fetch(`${API}/auth/v1/logout?scope=local`, {method: 'POST', headers: {apikey: CLE, Authorization: `Bearer ${s.acces}`}}).catch(() => {});
});

async function demarrer() {
  const q = new URLSearchParams(location.search);
  try {
    if (q.has('code') || q.has('error')) {
      history.replaceState(null, '', RETOUR);
      const secret = sessionStorage.getItem('secret');
      sessionStorage.removeItem('secret');
      if (!q.has('code') || !secret) return accueil('Connexion interrompue. Réessayez.');
      try { await jeton('pkce', {auth_code: q.get('code'), code_verifier: secret}); }
      catch (e) { if (e instanceof Deconnecte) return accueil('Connexion interrompue. Réessayez.'); throw e; }
    }
    if (!session) return accueil();
    const r = await appel('portail_role');
    if (r.role === 'aucun') {
      $('sortir').hidden = false;
      return page.replaceChildren(el('div', {className: 'carte entree'}, el('h2', {}, 'Pas encore d\'accès'),
        el('p', {}, 'Cette adresse Google n\'est pas invitée. Déconnectez-vous et essayez avec l\'adresse donnée à Biblioza.')));
    }
    editeur = r.role === 'editeur';
    await charger();
  } catch (e) { echec(e); }
}
demarrer();
