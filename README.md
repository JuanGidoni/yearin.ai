<a href="https://yearin.ai"><img src=".github/banner.png" alt="yearin.ai: your year in AI. Stats and a video from your coding agents' history." width="100%"></a>

<p align="center">
  <a href="https://yearin.ai">yearin.ai</a> ·
  <a href="#english">English</a> ·
  <a href="#español">Español</a> ·
  <a href="DEVELOPMENT.md">Development</a>
</p>

## English

**Your year in AI.** Stats and a shareable video from your coding agents' history.

```sh
npx yearin.ai
```

Requires Node.js 24+. It reads the logs your agents already keep on disk, prints a summary and opens a local page with your stats and a 9:16 video (MP4 or image).

Keep the local URL and any `--out` file private. The URL includes a temporary access key for this run. Only share the public link created with `--publish`. The CLI exits automatically. A local helper keeps the private preview available for one hour after its last visit.

### Privacy

- Everything is read and rendered on your machine.
- The CLI asks twice, with **Yes, rank me** and **Publish** highlighted. Use the arrows to choose, `d` for details and Enter to confirm each choice.
- [Rankings](https://yearin.ai/rankings) show the top 20 scores by category and use rounded totals, habit rates, longest session, agents, title, year and a hash of a random local key. Cloudflare supplies a two-letter country code. Country, agent and title charts require at least 30 participants per group.
- Keep `~/.config/yearin.ai/prefs.json` private. You need its key to update or delete your ranking.
- Prompts, code, commands, file names and projects never leave your machine.

### Public recap

Choose **Publish** after the CLI prints your summary to get a link like `https://yearin.ai/r/<uuid>`. Anyone with the link can see the public video, title, totals, activity calendar, hourly and weekday patterns, agents, tool categories and languages. The link preview is a personalized 1200×630 PNG. Publishing is separate from rankings. Press Space on the Publish prompt to list the link on worldwide boards and include your best world ranks. Country, cost and habit boards never link to recaps. Ranking again or republishing clears previous links unless you opt in again.

Publish again to update the same URL. Keep the edit key in `~/.config/yearin.ai/recap-<year>-<site hash>.json` to update or remove the page. With `--json --publish`, the result includes `publicUrl`. The rest of the JSON contains private data.

### Options

| Flag | |
| --- | --- |
| `-y, --year <yyyy>` | another year |
| `--yes` | skip questions. Only explicit `--share` or `--publish` flags send data. |
| `--share` | participate in world, country and habit rankings anonymously |
| `--link-ranking` | list your public recap with `--share --publish` |
| `--no-share` | keep everything local, including the recap |
| `--publish` / `--no-publish` | publish a public recap or skip the publication question |
| `--unpublish -y 2026` | delete the public page and image for 2026 |
| `--forget` | delete the ranking entry for the selected year |
| `--json` | print the stats as JSON |
| `-o, --out <file>` | save the stats JSON |
| `--no-open` | don't open the browser |
| `--no-cache` | re-read every log |
| `-p, --port <n>` | local port (default 2026) |

### Supported agents

Claude Code, Codex, Grok Build (Cursor), Copilot CLI, Gemini CLI, Qwen Code, OpenCode, Kilo, Amp, Droid, Kimi Code, Pi, OpenClaw, Goose, Cline and Roo Code.

> **Claude Code deletes transcripts after 30 days.** To keep the whole year, raise `cleanupPeriodDays` in `~/.claude/settings.json`.

### Development

See [DEVELOPMENT.md](DEVELOPMENT.md) to build, run, test and deploy yearin.ai.

### Sponsors

Thanks to [DonDominio](https://www.dondominio.com) and [InfoJobs](https://www.infojobs.net) for sponsoring yearin.ai.

### License

MIT. Fonts: Geist by Vercel (OFL). Brand marks: LobeHub Icons (MIT).

---

## Español

**Tu año con la IA.** Estadísticas y un vídeo para compartir a partir del historial de tus agentes de programación.

```sh
npx yearin.ai
```

Necesita Node.js 24 o superior. Lee los registros que tus agentes ya guardan en disco, muestra un resumen y abre una página local con tus estadísticas y un vídeo 9:16 (MP4 o imagen).

No compartas la URL local ni los archivos de `--out`. La URL incluye una clave de acceso temporal para esta ejecución. Comparte solo el enlace público que crea `--publish`. El CLI termina solo. Un proceso auxiliar local mantiene la vista previa privada disponible durante una hora desde la última visita.

### Privacidad

- Todo se lee y se renderiza en tu máquina.
- El CLI pregunta dos veces, con **Yes, rank me** y **Publish** resaltadas. Elige con las flechas, pulsa `d` para ver los detalles y Enter para confirmar cada respuesta.
- Los [rankings](https://yearin.ai/rankings) muestran las 20 mejores puntuaciones de cada categoría y usan totales redondeados, porcentajes de hábitos, duración de la sesión más larga, agentes, título, año y un hash de una clave local aleatoria. Cloudflare aporta un código de país de dos letras. Los gráficos por país, agente y título necesitan al menos 30 participantes por grupo.
- No compartas `~/.config/yearin.ai/prefs.json`. Necesitas su clave para actualizar o borrar tu entrada del ranking.
- Los prompts, el código, los comandos, los nombres de archivo y los proyectos nunca salen de tu máquina.

### Resumen público

Elige **Publish** cuando el CLI muestre tu resumen para obtener un enlace como `https://yearin.ai/r/<uuid>`. Cualquiera con el enlace puede ver el vídeo público, el título, los totales, el calendario de actividad, los patrones por hora y día de la semana, los agentes, las categorías de herramientas y los lenguajes. La vista previa del enlace es un PNG personalizado de 1200×630. Publicar es independiente de los rankings. Pulsa Espacio al publicar para enlazar tu página en las clasificaciones mundiales e incluir tus mejores posiciones. Las tablas por país, gasto y hábitos nunca muestran enlaces. Volver a participar o publicar sin marcar la opción desvincula la página.

Vuelve a publicar para actualizar la misma URL. Guarda la clave de edición de `~/.config/yearin.ai/recap-<year>-<site hash>.json` para actualizar o eliminar la página. Con `--json --publish`, el resultado incluye `publicUrl`. El resto del JSON contiene datos privados.

### Opciones

| Opción | |
| --- | --- |
| `-y, --year <yyyy>` | otro año |
| `--yes` | omite las preguntas. Solo se envían datos con `--share` o `--publish` explícitos. |
| `--share` | participa de forma anónima en los rankings mundiales, por país y de hábitos |
| `--link-ranking` | enlaza tu página pública con `--share --publish` |
| `--no-share` | todo queda en local, también el resumen |
| `--publish` / `--no-publish` | publica un resumen público u omite la pregunta de publicación |
| `--unpublish -y 2026` | borra la página pública y la imagen de 2026 |
| `--forget` | borra tu entrada del ranking del año elegido |
| `--json` | muestra las estadísticas en JSON |
| `-o, --out <file>` | guarda las estadísticas en JSON |
| `--no-open` | no abre el navegador |
| `--no-cache` | vuelve a leer todos los registros |
| `-p, --port <n>` | puerto local (por defecto 2026) |

### Agentes compatibles

Claude Code, Codex, Grok Build (Cursor), Copilot CLI, Gemini CLI, Qwen Code, OpenCode, Kilo, Amp, Droid, Kimi Code, Pi, OpenClaw, Goose, Cline y Roo Code.

> **Claude Code borra las transcripciones a los 30 días.** Para conservar el año entero, sube `cleanupPeriodDays` en `~/.claude/settings.json`.

### Desarrollo

Consulta [DEVELOPMENT.md](DEVELOPMENT.md) para compilar, ejecutar, probar y desplegar yearin.ai.

### Patrocinadores

Gracias a [DonDominio](https://www.dondominio.com) e [InfoJobs](https://www.infojobs.net) por patrocinar yearin.ai.

### Licencia

MIT. Fuentes: Geist de Vercel (OFL). Logos de marcas: LobeHub Icons (MIT).
