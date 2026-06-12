import { beatFor, intParam, sendShareHtml } from './share-utils.js';

export default function handler(req, res) {
  const params = new URL(req.url || '/api/share-evolution', 'https://primal-hunt.local').searchParams;
  const winner = (params.get('winner') || 'Unknown').slice(0, 32);
  const kills = intParam(params, 'kills', 0);
  const rung = intParam(params, 'rung', 1);
  const rival = (params.get('rival') || '').slice(0, 32);
  const rivalRung = intParam(params, 'rivalRung', 0);
  const beat = beatFor(params);
  const rivalText = rival ? ` Closest rival: ${rival} at rung ${rivalRung}.` : '';
  sendShareHtml(req, res, {
    title: `${winner} Stands Alone - ${beat.label}`,
    description: `${kills} kills, rung ${rung}. ${beat.line}${rivalText}`,
    imageAlt: 'Primal Hunt Evolution cave-painting social preview',
    redirectPath: '/share/evolution.html',
  });
}
