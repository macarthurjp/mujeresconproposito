# MCP930 · Boutique solidaire (« Tienda Solidaria »)
# Dossier comptable consolidé pour validation professionnelle (DR-10)

**Version :** 1.0 · 2026-12-03 · Langue : français (version espagnole équivalente : `TIENDA-DOSSIER-CONTABLE-DEFINITIVO-ES.md`, qui fait
foi pour le libellé littéral des questions).
**Système décrit :** version candidate RC8, commit fonctionnel `10a0186` (figée ; non modifiée pour ce dossier).
**Statut :** validation comptable et fiscale **EN ATTENTE**. La boutique **n'est pas en service** (production : NO-GO).

> **Avertissement.** Ce dossier décrit la manière dont le système calcule et ce que le propriétaire a arrêté en tant que
> **décisions de gestion**. Aucune ne constitue un avis comptable ou fiscal. Le système n'est pas un logiciel de comptabilité : il ne
> produit ni écritures, ni factures fiscales, ni NCF, ni facture électronique. Le professionnel est invité à confirmer, corriger ou
> compléter chaque point dans les espaces prévus et à signer le §9.

---

## 1. Contexte

### 1.1 L'organisation
- **MCP930 (Mujeres con Propósito)** est une organisation **sans but lucratif enregistrée au Luxembourg**. Le système ne présume
  aucune forme juridique particulière ; ses documents mentionnent seulement « MCP930 » et un contact.
- La boutique fonctionnera **initialement en République dominicaine** : prix en **pesos dominicains (DOP)**, ITBIS (taxe dominicaine
  sur la valeur ajoutée) par article, acheteurs et vendeurs dans ce pays.
- Cette double localisation (entité au Luxembourg, activité en République dominicaine) explique la présentation bilingue du dossier
  et la demande d'intervention de professionnels des **deux juridictions** le cas échéant (§9).

### 1.2 Modèle économique (circulation de l'argent)
1. Les **vendeurs sont externes** à MCP930 et **restent propriétaires** de leurs articles. MCP930 n'achète pas, ne stocke pas pour
   son propre compte et ne revend pas.
2. L'**acheteur paie directement le vendeur** le prix total (ITBIS compris). MCP930 **n'encaisse pas** le prix et n'agit pas comme
   intermédiaire de paiement. La boutique enregistre seulement la commande ; une personne autorisée marque ensuite le paiement comme
   confirmé.
3. Chaque **vendeur est fiscalement responsable** de sa vente et émet, le cas échéant, ses propres pièces. Les documents de la
   boutique indiquent expressément qu'ils **ne sont ni une facture fiscale ni un justificatif de paiement**.
4. En vertu d'un accord préalable avec MCP930, le vendeur verse ensuite à MCP930 une **contribution solidaire contractuelle** : un
   pourcentage (obligatoire, supérieur à 0, fixé par article) de la **vente nette** (après remise et avant ITBIS). La contribution
   **finance les activités** de MCP930. Sa **qualification** (don, commission, cotisation ou autre) fait l'objet de la question Q1.
5. Le vendeur verse la contribution sur le **compte bancaire de MCP930 en République dominicaine, en DOP** (décision du propriétaire).
6. La contribution est **exigible** lorsque l'opération du vendeur est **payée et livrée**. MCP930 la réclame au moyen d'un
   **décompte (« liquidación ») par vendeur** et la rapproche des encaissements reçus.

### 1.3 Flux opérationnel résumé
`commande (réservation) → paiement confirmé → livraison → décompte préparé (personne A) → validé (personne B) → encaissement(s)
enregistré(s) (avec pièce) → encaissement validé (personne différente de celle qui l'a saisi) → [ajustements autorisés, le cas échéant]
→ décompte clôturé`

Contrôles : deux personnes distinctes à chaque étape financière ; journal d'audit inaltérable ; pièces justificatives privées.

## 2. Formules en vigueur (inchangées depuis la première version)

Montants à 2 décimales ; pourcentages par article, copiés dans la commande (une modification ultérieure de l'article n'altère pas les
commandes passées). **Arrondi :** à 2 décimales, « demi s'éloignant de zéro » (montants positifs : demi vers le haut, 12,345 → 12,35),
**par ligne** ; les totaux sont la somme des lignes déjà arrondies.

| # | Notion | Formule |
|---|---|---|
| F1 | Sous-total de ligne | arrondi(prix hors ITBIS × quantité) |
| F2 | Remise de ligne | arrondi(sous-total × % remise) |
| F3 | **Vente nette** (base) | sous-total − remise |
| F4 | **ITBIS** de ligne | arrondi(vente nette × % ITBIS de l'article) |
| F5 | Total de ligne (payé par l'acheteur) | vente nette + ITBIS |
| F6 | **Contribution** de ligne | arrondi(vente nette × % contribution) — base : vente nette **avant** ITBIS |
| F9 | Totaux de la commande | somme des lignes arrondies |
| R1 | Remboursement par unités | montant = total de la ligne × unités rendues / unités (le dernier remboursement prend le reste exact) |
| R2 | Ventilation d'un remboursement cumulé R | nette = arrondi(nette ligne × R / total ligne) ; ITBIS = R − nette ; contribution remboursée = arrondi(contribution ligne × nette remboursée / nette ligne) |
| L1 | Attendu d'un décompte | Σ contribution exigible des opérations incluses (payées, livrées, non décomptées) |
| L2 | Reçu | Σ « montant reçu » des encaissements **validés** |
| L3 | Ajustements autorisés | Σ ajustements approuvés de type « différence » et « avoir appliqué » |
| L4 | **Restant dû** | max(attendu − reçu − ajustements, 0) |
| L5 | **Excédent** | max(reçu + ajustements − attendu, 0) ; **jamais une contribution** : il est restitué ou conservé comme avoir du vendeur |
| L6 | Clôture | uniquement avec restant dû nul et excédent traité, par une personne différente de celle qui a préparé |

## 3. Exemples chiffrés en DOP

Taux d'ITBIS général configuré par défaut : 18 %. Les taux et pourcentages des exemples sont illustratifs.

**E1 · Une ligne, sans remise.** Nappe : 25 000,00 × 2 ; ITBIS 18 % ; contribution 20 %.
Sous-total 50 000,00 → remise 0,00 → **vente nette 50 000,00** → ITBIS 9 000,00 → **total 59 000,00** → **contribution 10 000,00**.
L'acheteur paie 59 000,00 **au vendeur**. Le vendeur verse ensuite **10 000,00** à MCP930.

**E2 · Remise et arrondi, deux lignes du même vendeur.**

| Ligne | Sous-total | Remise | Vente nette | ITBIS | Total | Contribution |
|---|---|---|---|---|---|---|
| Sac 1 499,99 × 3 ; remise 7,5 % ; ITBIS 18 % ; contribution 15 % | 4 499,97 | 337,50 (337,49775) | 4 162,47 | 749,24 (749,2446) | 4 911,71 | 624,37 (624,3705) |
| Livre 850,00 × 1 ; remise 0 % ; ITBIS 0 % (paramétré sur l'article) ; contribution 30 % | 850,00 | 0,00 | 850,00 | 0,00 | 850,00 | 255,00 |
| **Commande** | **5 349,97** | **337,50** | **5 012,47** | **749,24** | **5 761,71** | **879,37** |

**E3 · Arrondi par ligne ou sur le total (question Q2).** Trois articles distincts, chacun avec une vente nette de 94,99 et un ITBIS
de 18 %. Par ligne : 17,0982 → 17,10 × 3 = **51,30**. Sur le total : 284,97 × 18 % = 51,2946 → **51,29**. Écart : 0,01 DOP. Le système
arrondit **par ligne**.

**E4 · Remboursement partiel (question Q3).** Sur l'opération E1 (nette 50 000,00 ; ITBIS 9 000,00 ; total 59 000,00 ; contribution
10 000,00).
- *Par unités* (1 sur 2) : montant 29 500,00 → nette 25 000,00 · ITBIS 4 500,00 · contribution remboursée 5 000,00 → contribution
  restante 5 000,00.
- *Par montant* (10 000,00) : nette = 50 000 × 10 000 / 59 000 = 8 474,576… → **8 474,58** · ITBIS = 10 000,00 − 8 474,58 = **1 525,42** ·
  contribution remboursée = 10 000 × 8 474,58 / 50 000 = 1 694,916 → **1 694,92** → contribution restante **8 305,08**.

**E5 · Décompte avec encaissement partiel.** Attendu 10 000,00 (E1, payée et livrée). Premier encaissement crédité 9 500,00 → restant
dû **500,00** → clôture impossible. Second encaissement 500,00 → restant dû 0,00 → clôture par une personne différente de celle qui
a préparé.

**E6 · Frais bancaires (décision DEC-Q6).** Le vendeur vire 10 000,00 et la banque de MCP930 prélève 150,00 à la réception : **9 850,00
sont crédités**. Saisie conforme à DEC-Q6 : « montant reçu » = **9 850,00** (montant effectivement crédité) → restant dû **150,00**, que
le vendeur doit compléter. *Saisie incorrecte :* 10 000,00 avec 150,00 dans le champ « frais » : le système afficherait un restant dû
nul et MCP930 aurait supporté les frais (voir §7, L-1).

**E7 · Avoir en faveur du vendeur (questions Q4 et RC8-3).** Après la clôture du décompte de E1, l'opération est intégralement
remboursée : la contribution déjà versée (10 000,00) devient un **avoir en faveur du vendeur de 10 000,00**. Dans un décompte ultérieur
(1 nappe : total 29 500,00, contribution 5 000,00), un ajustement « avoir appliqué » de 5 000,00 est proposé puis approuvé par deux
personnes distinctes → restant dû 0,00 → clôture. Il reste un **avoir de 5 000,00**, suivi lors de la revue mensuelle puis, à 90 jours,
dans la notification manuelle (DEC-Q4).

**E8 · Excédent.** Attendu 5 000,00 ; avoir appliqué 3 000,00 ; le vendeur vire en plus 5 000,00. Reçu + ajustements − attendu =
**3 000,00 d'excédent** : ce n'est pas une contribution ; il doit être restitué au vendeur ou conservé comme nouvel avoir avant la
clôture.

## 4. Décisions du propriétaire (gestion, non avis professionnel)

| ID | Décision | Point à valider par le professionnel |
|---|---|---|
| DEC-Q5 | Monnaie unique **DOP** ; ni conversion ni multidevise | Enregistrement, dans la comptabilité de MCP930 (Luxembourg), des contributions reçues en DOP |
| DEC-Q6 | Les frais bancaires sont **entièrement à la charge du vendeur** ; MCP930 doit recevoir la contribution **intégrale** ; clause dans l'accord avec les vendeurs | Enregistrement de tout frais débité à MCP930 ; pertinence de la clause |
| DEC-Q4 | Revue **mensuelle** des avoirs ; notification **manuelle** à **90 jours** ; **pas d'expiration** ; application manuelle avec double validation | Traitement des avoirs et de leur imputation |
| DEC-Q3 | Privilégier les remboursements **totaux** ; partiels seulement à titre exceptionnel, avec justification documentée et **revue préalable par un professionnel comptable externe** ; tant qu'il n'y en a pas, **aucun n'est autorisé** (O-14) | Méthode de ventilation de E4 |
| DEC-Q7 | Obligations légales ; durées **différenciées** par type de document ; conservation privée, accès restreint et audit | **Durées** précises par type de document |
| DEC-RC8-2 | Tout ajustement **de différence** exige un **accord écrit avec le vendeur + une preuve documentaire** ; double validation et traçabilité (les avoirs issus de remboursements ou d'excédents ne sont pas des ajustements de différence) | Suffisance du justificatif |

## 5. Questions au professionnel

Pour chaque question : texte original (ES), traduction, situation actuelle, décision du propriétaire (le cas échéant) et espace de
réponse. Indiquer la juridiction visée par la réponse (**RD** = République dominicaine, **LU** = Luxembourg).

### Q1 · Qualification de la contribution et document
**Texte (ES) :** «Clasificación del aporte (donación, comisión, cuota u otra) y documento que debe emitir MCP930 al recibirlo (DR-10, P09).»
**Traduction :** Qualification de la contribution (don, commission, cotisation ou autre) et document que MCP930 doit émettre à sa réception.
**Situation actuelle :** contribution obligatoire par accord ; le système n'émet aucun document au vendeur ; elle est enregistrée comme
« contribution reçue » avec sa pièce. **Décision du propriétaire :** aucune (dépend de l'avis). **Bloquant :** oui (encaissement des contributions).
**Options :** don · commission · cotisation · autre : ________ · Document à émettre : aucun / reçu / autre : ________

| Réponse | Juridiction (RD/LU) | Observations | Recommandation |
|---|---|---|---|
| | | | |

### Q2 · Arrondi
**Texte (ES) :** «Método de redondeo (mitad lejos de cero) y redondeo por línea: ¿aceptable? (P-02, P14).»
**Traduction :** Méthode d'arrondi (demi s'éloignant de zéro) et arrondi par ligne : acceptable ?
**Situation actuelle :** §2 et E3. **Décision du propriétaire :** l'arrondi par ligne a été fixé par le propriétaire (P14) ; la **méthode**
relève du professionnel. **Bloquant :** oui (chaque commande).
**Options :** acceptable · non acceptable (indiquer la méthode) : ________

| Réponse | Juridiction | Observations | Recommandation |
|---|---|---|---|
| | | | |

### Q3 · Remboursement partiel
**Texte (ES) :** «Reembolso parcial: ¿es correcto el reparto proporcional de ITBIS y aporte por fracción acumulada?»
**Traduction :** Remboursement partiel : la ventilation proportionnelle de l'ITBIS et de la contribution par fraction cumulée est-elle correcte ?
**Situation actuelle :** formules R1-R2, exemple E4. **Décision du propriétaire :** DEC-Q3. **Bloquant :** non (avec DEC-Q3).
**Options :** correcte · incorrecte (indiquer la méthode) : ________

| Réponse | Juridiction | Observations | Recommandation |
|---|---|---|---|
| | | | |

### Q4 · Avoirs en faveur du vendeur
**Texte (ES) :** «Crédito a favor del vendedor: ¿tratamiento contable de la compensación en liquidaciones futuras y su plazo máximo?»
**Traduction :** Avoir en faveur du vendeur : traitement comptable de son imputation sur des décomptes futurs et délai maximal ?
**Situation actuelle :** E7 ; imputation uniquement manuelle avec double validation ; pas d'expiration. **Décision du propriétaire :** DEC-Q4.
**Bloquant :** non.

| Réponse | Juridiction | Observations | Recommandation |
|---|---|---|---|
| | | | |

### Q5 · Monnaie et enregistrement
**Texte (ES) :** «Recepción en EUR: tipo de cambio a usar para el registro (efectivo, de referencia u oficial) y tratamiento de la
diferencia de cambio.»
**Traduction :** Réception en EUR : taux de change à retenir pour l'enregistrement (effectif, de référence ou officiel) et traitement de
l'écart de change.
**Situation actuelle :** depuis RC8, le système fonctionne en une seule monnaie et n'enregistre aucun taux de change. **Décision du
propriétaire :** DEC-Q5 (DOP). **Demande :** comment enregistrer dans la comptabilité de MCP930 (entité luxembourgeoise) les
contributions reçues en DOP, et le traitement de toute conversion opérée par la banque hors du système. **Compte de réception (décision du propriétaire, RC8.1) :** compte bancaire **en République dominicaine**, en **DOP**
(monnaie opérationnelle). Les coordonnées bancaires seront communiquées au professionnel par un canal privé (elles ne figurent pas dans ce document). **Bloquant :** non.

| Réponse | Juridiction | Observations | Recommandation |
|---|---|---|---|
| | | | |

### Q6 · Frais bancaires
**Texte (ES) :** «Comisiones bancarias: ¿quién las asume y cómo se registran?»
**Traduction :** Frais bancaires : qui les supporte et comment sont-ils enregistrés ?
**Situation actuelle :** E6. **Décision du propriétaire :** DEC-Q6 (à la charge du vendeur). **Demande :** enregistrement comptable de tout
frais débité à MCP930 et observations sur la clause contractuelle. **Bloquant :** non.

| Réponse | Juridiction | Observations | Recommandation |
|---|---|---|---|
| | | | |

### Q7 · Conservation
**Texte (ES) :** «Conservación: plazo y formato de custodia de justificantes y exportaciones.»
**Traduction :** Conservation : durée et format de conservation des pièces justificatives et des exportations.
**Situation actuelle :** pièces privées, non supprimables depuis l'application, accès sur autorisation et liens valables 60 s ;
exportations journalisées contenant des données personnelles (nom et téléphone de l'acheteur). **Décision du propriétaire :** DEC-Q7.
**Demande :** durée par type de document. **Bloquant :** avant la première pièce réelle.

| Type de document | Durée (RD) | Durée (LU) | Format / observations |
|---|---|---|---|
| Pièces d'encaissement des contributions | | | |
| Pièces de remboursement | | | |
| Preuves d'ajustements (accords écrits) | | | |
| Exportations contenant des données personnelles | | | |
| Journal d'audit | | | |

### RC8-1 · Frais : charge distincte ou contribution réduite
**Texte (ES) :** «¿es correcto tratar la comisión bancaria como gasto separado y no como menor aporte?»
**Traduction :** Est-il correct de traiter les frais bancaires comme une charge distincte et non comme une réduction de la contribution ?
**Situation actuelle :** le système ne réduit pas le montant reçu des frais saisis ; avec DEC-Q6, la contribution doit arriver intégralement (E6).

| Réponse | Juridiction | Observations | Recommandation |
|---|---|---|---|
| | | | |

### RC8-2 · Justificatif d'un ajustement « différence »
**Texte (ES) :** «¿Qué soporte documental basta para un ajuste "diferencia"?»
**Traduction :** Quel justificatif suffit pour un ajustement « différence » ?
**Situation actuelle :** justification écrite (15 caractères minimum) et preuve jointe obligatoires ; approbation par une seconde
personne. **Décision du propriétaire :** DEC-RC8-2 (accord écrit + preuve).

| Réponse | Juridiction | Observations | Recommandation |
|---|---|---|---|
| | | | |

### RC8-3 · Avoirs à la clôture d'une période
**Texte (ES) :** «¿Cómo se deben reflejar los créditos a favor del vendedor pendientes al cierre de un periodo?»
**Traduction :** Comment refléter les avoirs en faveur des vendeurs non imputés à la clôture d'une période ?
**Situation actuelle :** le rapport « vendeurs » indique le solde en faveur de chaque vendeur ; le système ne produit pas d'écritures.

| Réponse | Juridiction | Observations | Recommandation |
|---|---|---|---|
| | | | |

### H-1 · Base de l'ITBIS (question antérieure)
**Texte (ES) :** «¿La base imponible del ITBIS es la venta neta tras descuento?»
**Traduction :** La base imposable de l'ITBIS est-elle la vente nette après remise ?
**Situation actuelle :** F4 (ITBIS sur la vente nette, taux par article ; prix affichés hors ITBIS). Le vendeur est fiscalement responsable.

| Réponse | Juridiction | Observations | Recommandation |
|---|---|---|---|
| | | | |

### H-2 · Base de la contribution (question antérieure)
**Texte (ES) :** «¿El aporte debe calcularse sobre la venta neta (como hoy) o sobre otra base?»
**Traduction :** La contribution doit-elle être calculée sur la vente nette (comme aujourd'hui) ou sur une autre base ?
**Situation actuelle :** F6 (vente nette avant ITBIS ; règle de gestion P07 du propriétaire).

| Réponse | Juridiction | Observations | Recommandation |
|---|---|---|---|
| | | | |

### H-3 · Moment de comptabilisation (question antérieure)
**Texte (ES) :** «¿En qué momento se reconoce el aporte (pago confirmado) y cómo se trata un reembolso posterior a una liquidación (ajuste)?»
**Traduction :** À quel moment la contribution est-elle comptabilisée (paiement confirmé) et comment traiter un remboursement postérieur à
un décompte (ajustement) ?
**Situation actuelle :** le système distingue la contribution *estimée* (commande non payée), *confirmée* (payée), *exigible* (payée et
livrée), *reçue* (encaissement validé) et *décomptée* (décompte clôturé). Un remboursement ultérieur crée un avoir en faveur du vendeur
(E7) ; le décompte clôturé n'est pas réécrit.

| Réponse | Juridiction | Observations | Recommandation |
|---|---|---|---|
| | | | |

## 6. Synthèse des points bloquants

| Question | Bloque l'ouverture ? |
|---|---|
| Q1 | **Oui** pour confirmer l'encaissement des contributions |
| Q2, H-1, H-2 | **Oui** : concernent chaque commande dès la première |
| Q7 | Avant la première pièce réelle |
| RC8-2 | Avant le premier ajustement réel |
| RC8-3, H-3 | Avant la première clôture comptable d'une période |
| Q3, Q4, Q5, Q6, RC8-1 | Non (décision du propriétaire appliquée dans l'intervalle) |

## 7. Limites connues du système utiles au professionnel
- **L-1 Frais.** Le champ « frais bancaires » de l'encaissement est informatif et ne réduit pas le montant reçu. Pour respecter DEC-Q6,
  on saisit comme reçu **le montant effectivement crédité** et l'on n'utilise pas ce champ pour absorber des frais (E6). Il s'agit d'une
  règle opérationnelle : le système ne l'impose pas.
- **L-2 Avoirs issus d'un excédent.** Ils figurent dans le solde en faveur du rapport « vendeurs », mais **pas** dans la liste détaillée
  « ajustements par vendeur » (qui ne reprend que les avoirs liés à une opération). La revue mensuelle doit utiliser les deux.
- **L-3 Alertes.** Aucune alerte automatique à 90 jours : la notification est manuelle (DEC-Q4).
- **L-4 Revue préalable des remboursements partiels.** Le système exige un motif mais ne peut pas vérifier la revue comptable préalable
  (DEC-Q3) : contrôle de procédure.
- **L-5 Fin de conservation.** Les pièces ne peuvent pas être supprimées depuis l'application ; leur suppression au terme du délai légal
  exigera une procédure technique autorisée.
- **L-6** Le système **n'est pas** une comptabilité : il ne produit ni écritures, ni factures fiscales, NCF ou facture électronique ; les
  exportations sont des rapports de gestion.

## 8. Documentation d'appui (en espagnol, à la disposition du professionnel)
Matrice des formules avec renvoi au code (`TIENDA-MATRIZ-FORMULAS.md`), cas financiers vérifiés par calcul indépendant
(`TIENDA-CASOS-FINANCIEROS.md`, 20/20), règles de gestion du propriétaire P01-P17 (`TIENDA-DECISIONES-FINANCIERAS-P01-P17.md`),
modèle RC8 (`TIENDA-RC8-ARQUITECTURA-Y-MODELO.md`).

## 9. Identification et signature du professionnel

| Champ | République dominicaine | Luxembourg |
|---|---|---|
| Nom et prénom | | |
| Profession / titre | | |
| N° d'inscription à l'ordre ou au registre professionnel | | |
| Cabinet | | |
| Questions traitées (Q1-Q7, RC8-1…3, H-1…3) | | |
| Portée et réserves de l'avis | | |
| Lieu et date | | |
| Signature et cachet | | |

Observations générales :

&nbsp;

&nbsp;

*DR-10 ne sera considéré comme clos qu'avec le présent document signé. Les décisions du propriétaire du §4 ne remplacent pas cet avis.*
