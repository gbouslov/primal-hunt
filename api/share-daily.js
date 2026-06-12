import { intParam, sendShareHtml, styleLabel } from './share-utils.js';

export default function handler(req, res) {
  const params = new URL(req.url || '/api/share-daily', 'https://primal-hunt.local').searchParams;
  const meat = intParam(params, 'meat', 0);
  const mammoths = intParam(params, 'mammoths', 0);
  const bison = intParam(params, 'bison', 0);
  const deaths = intParam(params, 'deaths', 0);
  const best = intParam(params, 'best', 0);
  const style = styleLabel(params.get('style') || '');
  sendShareHtml(req, res, {
    title: `${meat} Meat - Primal Hunt Daily Saga`,
    description: `${mammoths} mammoths, ${bison} bison, ${deaths} deaths, ${best}m best throw. ${style}.`,
    imageAlt: 'Primal Hunt cave-painting mammoth hunt social preview',
    redirectPath: '/share/daily-card.html',
  });
}
