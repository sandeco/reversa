# Instalación

## Requisitos

- **Node.js 18+** instalado en tu máquina

Si no tienes Node.js, instálalo en [nodejs.org](https://nodejs.org) y vuelve aquí.

---

## Un comando, eso es todo

En la raíz del proyecto heredado que quieres analizar:

```bash
npx reversa install
```

El instalador hace todo esto por ti:

1. Detecta los motores de IA presentes en el entorno (Claude Code, Codex, Cursor, Gemini CLI, Windsurf)
2. Instala todos los agentes incluidos en el paquete, de los 11 Teams, incluidos los traductores (no hay selección de equipos ni de agentes)
3. Recopila el nombre del proyecto, idioma y preferencias
4. Copia los agentes a `.agents/skills/` y `.claude/skills/` (para Claude Code)
5. Crea el archivo de entrada del motor (`CLAUDE.md`, `AGENTS.md`, etc.)
6. Crea la estructura `.reversa/` con estado, configuración y plan
7. Genera el manifiesto SHA-256 para actualizaciones seguras en el futuro

Es como `npm install`, pero para tu equipo de agentes de ingeniería inversa.

---

## Qué se crea en el proyecto

```
proyecto-heredado/
├── .reversa/               ← estado, config y contexto del análisis
├── .agents/skills/         ← agentes universales (todos los motores)
├── .claude/skills/         ← mirror para Claude Code
├── CLAUDE.md               ← punto de entrada para Claude Code (si se detecta)
├── AGENTS.md               ← punto de entrada para Codex (si se detecta)
└── _reversa_sdd/           ← donde se generarán las specs (vacío inicialmente)
```

!!! note "Archivos que pueden cambiar"
    El instalador puede actualizar archivos de entrada y `.gitignore`. Una reinstalación puede reemplazar skills y configuraciones. Revisa los cambios antes del commit.

---

## Backup antes de empezar

!!! warning "Recomendación fuerte: haz un backup"
    Antes de instalar Reversa o iniciar el análisis, toma estas precauciones.

    1. Asegúrate de que todos los archivos están commiteados en Git
    2. Ten el repositorio en GitHub, GitLab o Bitbucket
    3. Haz una copia local de la carpeta como seguridad extra: `cp -r mi-proyecto mi-proyecto-backup`

    Comprueba la copia de seguridad antes de restaurar archivos.

---

## Agregar otro motor después

Si quieres añadir soporte para otro motor más tarde:

```bash
npx reversa add-engine
```

El instalador detecta lo que ya existe y agrega solo lo que falta.
