import { type Plugin, defineConfig } from 'vite';

/** Puts the script inside index.html, so the whole game is one file that runs from anywhere. */
const oneFile = (): Plugin => ({
  name: 'one-file',
  enforce: 'post',
  generateBundle(_, bundle) {
    const page = bundle['index.html'];
    if (page?.type !== 'asset') return;
    let html = String(page.source);
    for (const [name, f] of Object.entries(bundle)) {
      if (f.type !== 'chunk') continue;
      html = html.replace(/\s*<script type="module"[^>]*><\/script>/, '');
      const code = f.code.replace(/<\/script/g, '<\\/script');
      html = html.replace('</body>', () => `<script type="module">\n${code}</script>\n  </body>`);
      delete bundle[name];
    }
    page.source = html;
  },
});

// Relative base so it also works on GitHub Pages under /beachvball/.
export default defineConfig({ base: './', build: { minify: false, modulePreload: false }, plugins: [oneFile()] });
