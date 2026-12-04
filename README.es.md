# Scale One Lab MCP

**Languages:** [English](README.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · [Français](README.fr.md) · [Deutsch](README.de.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Русский](README.ru.md) · [العربية](README.ar.md) · [हिन्दी](README.hi.md) · [Italiano](README.it.md) · [Türkçe](README.tr.md) · [Bahasa Indonesia](README.id.md)

> Esta es una guía de inicio localizada. [README.md](README.md) en inglés es la fuente canónica para versiones, recuentos de herramientas, compatibilidad y límites actuales.

Servidor MCP local e independiente para flujos de trabajo revisables en Adobe Premiere Pro con Claude, Cursor, Codex y otros clientes compatibles con MCP. Es gratuito, tiene licencia MIT y se publica en npm únicamente como [`@scaleonelab/scale-one-lab-mcp`](https://www.npmjs.com/package/@scaleonelab/scale-one-lab-mcp).

Este proyecto no está afiliado ni respaldado por Adobe Inc.

## Funciones principales

- Inspeccionar proyectos, secuencias, pistas, clips, marcadores y metadatos.
- Ejecutar ediciones estructuradas mediante el panel CEP de producción.
- Usar herramientas UXP documentadas y condicionadas por capacidades en Premiere 25.6 o posterior.
- Preparar exportaciones, comprobar archivos y organizar entregas revisables.
- Devolver resultados verificables: `verified`, `committed_unverified`, `not_applied` o error.

Una herramienta registrada no demuestra que una versión concreta de Premiere la admita. Las pruebas automatizadas validan el paquete, no una sesión real de Premiere.

## Inicio rápido

Requisitos: Node.js 20.19 o posterior, Premiere Pro 2020–2026 y un cliente MCP compatible.

```bash
npm install -g @scaleonelab/scale-one-lab-mcp
scale-one-lab-mcp --install-cep
```

Reinicia Premiere Pro y configura tu cliente para ejecutar:

```json
{
  "mcpServers": {
    "scale-one-lab-mcp": {
      "command": "scale-one-lab-mcp"
    }
  }
}
```

Empieza con `verify_premiere_connection`. No realices cambios hasta confirmar que el puente funciona. Usa un proyecto duplicado para la primera prueba.

## Arquitectura y seguridad

El servidor Node.js local usa stdio para comunicarse con el cliente MCP. El panel CEP se comunica mediante IPC privado basado en archivos. UXP es un backend de vista previa autenticado y consciente de capacidades; una mutación UXP fallida nunca se reintenta silenciosamente mediante CEP o QE DOM.

Los scripts inseguros están desactivados de forma predeterminada. La telemetría es opcional y no recopila prompts, argumentos, resultados, tokens, rutas de proyectos ni nombres de archivos multimedia.

## Más información

[Guía de instalación](README.md) · [Herramientas publicadas](docs/supported-actions.md) · [Solución de problemas](README.md#troubleshooting) · [Hechos de la versión](docs/release-facts.md) · [Seguridad](SECURITY.md) · [Contribuir](CONTRIBUTING.md)

## Licencia

[MIT](LICENSE)

