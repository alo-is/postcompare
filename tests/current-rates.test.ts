import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import type { OperatorData } from '../src/lib/types';
import { compare } from '../src/lib/comparison-engine';
import { loadAllOperators } from '../src/lib/data-loader';

const operatorsDir = path.resolve(process.cwd(), 'data', 'operators');

function loadOperator(filename: string): OperatorData {
  return yaml.load(
    fs.readFileSync(path.join(operatorsDir, filename), 'utf-8'),
  ) as OperatorData;
}

function domesticRate(operator: OperatorData, maxWeightG: number) {
  return operator.letters.domestic.find((rate) => rate.max_weight_g === maxWeightG);
}

function internationalRate(
  operator: OperatorData,
  country: string,
  maxWeightG: number,
) {
  return operator.letters.international.zones
    .find((zone) => zone.countries.includes(country))
    ?.rates.find((rate) => rate.max_weight_g === maxWeightG);
}

describe('verified current postal rates', () => {
  it('uses bpost Europe letter rate up to 50g from the 2027 tariff', () => {
    const bpost = loadOperator('bpost-be.yaml');

    expect(internationalRate(bpost, 'FR', 50)?.price_eur).toBe(3.36);
    expect(bpost.operator.sources).toContainEqual(expect.objectContaining({
      url: 'https://www.bpost.be/fr/tarifs-particuliers-2027',
      retrieved_at: '2026-12-27',
    }));
  });

  it('uses the single 2027 PostNL international letter tariff for every destination', () => {
    const postnl = loadOperator('postnl-nl.yaml');

    for (const country of ['BE', 'FR', 'SE', 'PT', 'GB', 'CH']) {
      expect([20, 50, 100, 350, 2000].map(
        (weight) => internationalRate(postnl, country, weight)?.price_eur,
      )).toEqual([2.30, 4.60, 6.90, 9.20, 11.50]);
    }
    expect(postnl.operator.sources).toContainEqual(expect.objectContaining({
      url: 'https://www.postnl.nl/api/assets/blt43aa441bfc1e29f2/bltbbf1c4a1222d298d/tarievenboekje-januari-2027.pdf',
      effective_from: '2027-01-01',
    }));
  });

  it('uses only the verified Posti domestic and international priority letter tiers', () => {
    const posti = loadOperator('posti-fi.yaml');

    expect(posti.letters.domestic.map(({ max_weight_g, price_eur }) => [max_weight_g, price_eur]))
      .toEqual([[50, 3.00], [250, 6.00], [1000, 12.00], [2000, 18.00]]);
    expect(posti.letters.international.zones[0].rates.map(({ max_weight_g, price_eur }) => [max_weight_g, price_eur]))
      .toEqual([[20, 3.35], [50, 4.25], [100, 6.70], [250, 10.05], [500, 16.75], [1000, 30.15], [2000, 50.25]]);
    expect(posti.operator.sources).toContainEqual(expect.objectContaining({
      url: 'https://www.posti.fi/en/sending/letters-and-postcards/letter-price-lists',
      effective_from: '2027-01-01',
    }));
  });

  it('uses the converted Posten Norge Europe letter price up to 50g', () => {
    const posten = loadOperator('posten-norge-no.yaml');

    expect(internationalRate(posten, 'FR', 50)?.price_eur).toBe(3.66);
    expect(posten.operator.sources).toContainEqual(expect.objectContaining({
      url: 'https://www.posten.no/priser-2027/utskriftsvennlige-prislister-2027/Priser-post-betalt-med-frimerker_01012027.pdf',
      effective_from: '2027-01-01',
    }));
  });

  it('uses the Royal Mail October 2026 letter prices converted from GBP', () => {
    const royalMail = loadOperator('royal-mail-gb.yaml');

    expect(royalMail.letters.domestic.slice(0, 2).map(({ price_eur }) => price_eur)).toEqual([1.09, 2.15]);
    expect(internationalRate(royalMail, 'FR', 100)?.price_eur).toBe(4.30);
  });

  it('marks all PostNord Denmark letter services unavailable', () => {
    const postnord = loadOperator('postnord-dk.yaml');

    expect(postnord.letters).toMatchObject({
      available: false,
      unavailable_since: '2026-01-01',
      notice: expect.any(Object),
    });
    expect(postnord.operator.sources).toEqual(expect.arrayContaining([{
      title: 'PostNord leverer sit sidste brev ved udgangen af 2025: Det betyder det for dig',
      url: 'https://www.postnord.dk/postnord-leverer-sit-sidste-brev-ved-udgangen-af-2025/',
      retrieved_at: '2026-08-10',
      effective_from: '2026-01-01',
    }]));
  });

  it('removes discontinued Poste Italiane Posta 1 services but keeps Postamail Internazionale', () => {
    const posteItaliane = loadOperator('poste-italiane-it.yaml');

    expect(posteItaliane.letters.domestic.some((rate) => rate.name.startsWith('Posta 1'))).toBe(false);
    expect(posteItaliane.letters.international.zones[0].rates.some(
      (rate) => rate.name === 'Postamail Internazionale',
    )).toBe(true);
    expect(posteItaliane.operator.sources).toContainEqual(expect.objectContaining({
      url: 'https://www.poste.it/variazione-servizio-postale-universale',
      effective_from: '2026-05-01',
    }));
  });

  it('uses the ELTA domestic A-priority small-letter rate up to 20g', () => {
    const elta = loadOperator('elta-gr.yaml');
    const rate = domesticRate(elta, 20);

    expect(rate).toEqual(expect.objectContaining({
      name: expect.stringContaining('προτεραιότητας'),
      price_eur: 2.20,
    }));
    expect(elta.operator.sources).toContainEqual(expect.objectContaining({
      url: 'https://e-stamp.elta.gr/',
      retrieved_at: '2026-08-10',
    }));
  });

  it('uses the Croatia domestic and international letter rates up to 50g and universal parcel tier up to 2kg', () => {
    const hrvatskaPosta = loadOperator('hrvatska-posta-hr.yaml');

    expect(domesticRate(hrvatskaPosta, 50)?.price_eur).toBe(0.90);
    expect(internationalRate(hrvatskaPosta, 'FR', 50)?.price_eur).toBe(1.70);
    expect(hrvatskaPosta.parcels.domestic.filter((rate) => rate.max_weight_kg <= 2))
      .toEqual([expect.objectContaining({ max_weight_kg: 2, price_eur: 5.96 })]);
    expect(hrvatskaPosta.operator.sources).toContainEqual(expect.objectContaining({
      url: 'https://www.posta.hr/UserDocsImages/hp/dokumenti/cjenici/2026/IZVADAK_IZ_CJENIKA_POSTANSKIH_USLUGA_U_UNUTARNJEM_PROMETU%204-12-26.pdf?vel=308244',
      effective_from: '2026-12-04',
    }));
    expect(hrvatskaPosta.operator.sources).toContainEqual(expect.objectContaining({
      url: 'https://www.posta.hr/UserDocsImages/hp/dokumenti/cjenici/2026/IZVADAK_IZ_CJENIKA_POSTANSKIH_USLUGA_U_MEDJUNARODNOM_PROMETU_1-8-26_2.pdf?vel=358201',
      effective_from: '2026-08-01',
    }));
  });

  it('uses the Lietuvos paštas domestic letter rate up to 50g', () => {
    const lietuvosPastas = loadOperator('lietuvos-pastas-lt.yaml');

    expect(domesticRate(lietuvosPastas, 50)?.price_eur).toBe(1.65);
    expect(lietuvosPastas.operator.sources).toContainEqual(expect.objectContaining({
      url: 'https://www.post.lt/sites/default/files/tarptautin%C4%97s%20siuntos/UPP_tarifai_2027-01-01.pdf',
      effective_from: '2027-01-01',
    }));
  });

  it.each([
    { origin: 'GR', type: 'letter' as const, boundary: 2000, above: 2001, price: 5.20 },
    { origin: 'LT', type: 'letter' as const, boundary: 2000, above: 2001, price: 5.80 },
    { origin: 'HR', type: 'parcel' as const, boundary: 10, above: 10.01, price: 6.84 },
  ])('stops $origin current $type results at the verified weight boundary', ({
    origin,
    type,
    boundary,
    above,
    price,
  }) => {
    const operators = loadAllOperators();

    expect(compare(operators, {
      type,
      weight: boundary,
      origin,
      destination: 'domestic',
    })).toEqual([expect.objectContaining({ priceEur: price })]);
    expect(compare(operators, {
      type,
      weight: above,
      origin,
      destination: 'domestic',
    })).toEqual([]);
  });
});

describe('rates effective 2027-01-01, verified on 2026-12-27', () => {
  const prices = (rates: Array<{ price_eur: number }>) => rates.map(({ price_eur }) => price_eur);

  it('uses the La Poste 2027 green letter and Colissimo grids', () => {
    const fr = loadOperator('la-poste-fr.yaml');

    expect(prices(fr.letters.domestic)).toEqual([1.67, 3.34, 5.76, 7.98, 10.13, 12.26]);
    expect(prices(fr.parcels.domestic)).toEqual([5.79, 7.99, 9.79, 10.09, 11.79, 18.29, 26.69, 33.79, 41.79]);
    expect(internationalRate(fr, 'DE', 20)?.price_eur).toBe(2.45);
  });

  it('uses the Deutsche Post 2027 prices and weight limits', () => {
    const dp = loadOperator('deutsche-post-de.yaml');

    expect(dp.letters.domestic.map(({ max_weight_g, price_eur }) => [max_weight_g, price_eur]))
      .toEqual([[20, 1.15], [50, 1.25], [1000, 2.35], [2000, 5.00]]);
    expect([20, 50, 500, 1000].map((weight) => internationalRate(dp, 'FR', weight)?.price_eur))
      .toEqual([1.45, 2.10, 3.80, 6.80]);
    expect(dp.operator.sources).toContainEqual(expect.objectContaining({
      url: 'https://www.deutschepost.de/de/a/aenderungen2027.html',
      effective_from: '2027-01-01',
    }));
  });

  it('uses the Austrian Post 2027 PRIORITY international letter prices', () => {
    const at = loadOperator('osterreichische-post-at.yaml');

    expect([20, 75, 2000].map((weight) => internationalRate(at, 'DE', weight)?.price_eur))
      .toEqual([1.50, 2.45, 8.70]);
  });

  it('uses the Swiss and Liechtenstein 2027 letter prices at the ECB rate of 2026-12-24', () => {
    for (const filename of ['la-poste-suisse-ch.yaml', 'liechtenstein-post-li.yaml']) {
      const operator = loadOperator(filename);
      const standard = operator.letters.domestic.filter(({ max_weight_g }) => max_weight_g === 50);

      expect(prices(standard).sort()).toEqual([1.19, 1.51]); // CHF 1.10 and 1.40
      expect([20, 100, 500].map((weight) => internationalRate(operator, 'FR', weight)?.price_eur))
        .toEqual([2.16, 4.87, 13.52]);
    }
  });

  it('uses the Posten Norge 2027 domestic Ekstra stort stamp price', () => {
    expect(domesticRate(loadOperator('posten-norge-no.yaml'), 2000)?.price_eur).toBe(6.85);
  });
});
