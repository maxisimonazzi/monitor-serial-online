// El manifiesto de la app instalable, uno por idioma. Todos son la misma app (el mismo id): cambia el
// idioma de los textos y la página que abre.
import type { APIRoute } from 'astro';
import { IDIOMAS, LISTA_IDIOMAS, carpetaDe, type Idioma } from '../../idiomas/index.ts';

export function getStaticPaths() {
  return LISTA_IDIOMAS.map((idioma) => ({ params: { idioma: carpetaDe(idioma).replace(/\/$/, '') || undefined }, props: { idioma } }));
}

export const GET: APIRoute = ({ props }) => {
  const idioma = props.idioma as Idioma;
  const { idioma: datos, pagina } = IDIOMAS[idioma];
  const base = import.meta.env.BASE_URL.replace(/\/?$/, '/');
  const manifiesto = {
    name: pagina.nombreApp,
    short_name: pagina.nombreApp,
    description: pagina.descripcionApp,
    lang: datos.codigo,
    dir: 'ltr',
    id: base,
    start_url: base + carpetaDe(idioma),
    scope: base,
    display: 'standalone',
    background_color: '#0d0f0e',
    theme_color: '#0d0f0e',
    categories: ['developer', 'utilities'],
    icons: [
      { src: `${base}icono-192.png`, sizes: '192x192', type: 'image/png' },
      { src: `${base}icono-512.png`, sizes: '512x512', type: 'image/png' },
      { src: `${base}icono-maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
  return new Response(JSON.stringify(manifiesto, null, 2) + '\n', { headers: { 'Content-Type': 'application/manifest+json' } });
};
