# Quality Report (fg-report-quality)

**Comando:** `/fg-report-quality`
**Fase:** Forward (después de `/reversa-quality`, opcional)

---

## 📊 El analista que convierte la planilla en un panel

La auditoría ya está hecha y los números están en un informe de texto largo. El analista no rehace la auditoría ni cambia una sola cifra: toma los mismos resultados y los organiza en una página con una franja de color, un medidor de puntuación y gráficos, para que cualquiera vea en segundos cómo está la feature y qué fue reprobado.

---

## Qué hace

`fg-report-quality` convierte el informe de `/reversa-quality` de la feature activa (`audit/requirements-audit.md`) en una página HTML autocontenida. Solo cambia la forma de ver un informe que ya existe: no audita, no cambia el veredicto y no corrige el texto.

La skill lee el informe, extrae los ítems evaluados (`Q-NNN`), las categorías, el veredicto y el próximo paso a un JSON temporal fuera del repositorio y ejecuta el script `references/build-report.mjs`, que inyecta ese JSON en la plantilla fija de la skill (`references/template.html`). El aspecto es el mismo en todas las features. El JSON temporal se borra al final.

Esta skill es del fork `@flaviogarrido/reversa` y no existe en el paquete `reversa` original.

---

## Antes de empezar

| Verificación | Si falla |
|--------------|----------|
| `.reversa/active-requirements.json` apunta a una feature activa | Aborta y sugiere `/reversa-requirements` |
| `audit/requirements-audit.md` existe en la carpeta de la feature | Aborta y sugiere `/reversa-quality` |
| `requirements.md` no es más reciente que `requirements-audit.md` | Avisa que el informe puede estar desactualizado y solo sigue con tu confirmación |
| El informe tiene ítems `Q-NNN` y veredicto | Aborta explicando qué faltó. Nunca inventa ítems, categorías ni veredicto. |
| `node` está disponible | Aborta pidiendo instalar Node.js. No arma el HTML a mano como alternativa. |

---

## Qué muestra la página

| Sección | Contenido |
|---------|-----------|
| Encabezado | Nombre de la feature y fecha |
| Franja de veredicto | `Aprovado` (verde), `Aprovado com ressalvas` (ámbar) o `Reprovado` (rojo), el motivo y las dos reglas del criterio: hasta 3 reprobados, cero críticos |
| Puntuación | Medidor circular con el porcentaje y los totales |
| Aprobación por categoría | Gráfico de radar (solo con 3 o más categorías) |
| Resultado por categoría | Barras verde y roja con el marcador de cada categoría |
| Ítems evaluados | Chips de filtro (Todos, Reprobados, Aprobados), grupos por categoría, sello `CRITICAL` y detalle expandible de motivo y sugerencia en los reprobados |

El tema claro y oscuro sigue al sistema, y la página no depende de la red.

Totales, porcentaje y barras se calculan a partir de los ítems. La skill verifica que aprobados y reprobados coincidan con la tabla de resumen del informe; si el propio informe se contradice, la página sigue los ítems y la divergencia se señala en el resumen final.

---

## Qué produce

| Archivo | Contenido |
|---------|-----------|
| `<feature-dir>/audit/quality-report.html` | Página visual y autocontenida del informe de calidad, reescrita por completo en cada ejecución |

Es el único archivo que la skill escribe. `requirements.md`, `requirements-audit.md` y todos los demás archivos del proyecto quedan intactos. Para corregir un ítem reprobado, edita `requirements.md` a mano o usa `/reversa-clarify` o `/reversa-requirements`, y luego ejecuta `/reversa-quality` de nuevo.

Al final, la skill muestra la ruta absoluta de la página, el veredicto y el marcador (aprobados, reprobados, críticos), confirma que ningún artefacto de la feature fue modificado y repite el próximo paso del informe de calidad. Solo abre la página en el navegador si lo pides.

---

## Cuándo usar

Úsala después de `/reversa-quality`, cuando quieras revisar el resultado de forma visual o compartirlo con alguien que no va a leer el informe en Markdown:

```
/fg-report-quality
```

Si cambias `requirements.md` y ejecutas `/reversa-quality` de nuevo, ejecuta `/fg-report-quality` otra vez para actualizar la página.
