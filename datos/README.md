# Datos iniciales

## `banco_inicial_aru_350.csv`

Primer banco de entradas para la demo y la primera ronda de recolección. Se importa desde el panel: **Administrador → Banco de frases → Importar** (`POST /admin/lexicon/import`).

- **350 entradas:** 245 frases (70 %) y 105 palabras (30 %).
- **Columnas:** `texto_es`, `tipo` (`frase` | `palabra`), `categoria`. UTF-8 con BOM para que Excel muestre bien las tildes.
- **Frases:** de 4 a 12 palabras (media 7), en 14 categorías del contexto del altiplano boliviano (familia y hogar, saludos, comida, mercado, salud, campo, animales, clima, tiempo, trabajo, escuela, viaje, comunidad y fiestas, emociones).
- **Variedad gramatical** para que el modelo aprenda la morfología y no memorice: personas (yo, tú, él/ella, nosotros, ellos), presente/pasado/futuro y pasado relatado, preguntas, negaciones, órdenes, posesivos y relaciones de lugar y compañía.
- **Palabras:** vocabulario básico de alta frecuencia (números, colores, cuerpo, familia, 20 verbos comunes, comida, animales, naturaleza, tiempo y adjetivos).
- Sin nombres de personas ni datos personales; sin frases duplicadas ni casi iguales.
- Validado con el importador del backend: 350 importadas, 0 rechazadas.

**Pendiente:** revisión por un hablante de aymara antes de la recolección real. Palabras que pueden ser ambiguas al traducir: «ver» y «sal».

La meta de 100.000 muestras aprobadas no significa 100.000 entradas: con 3 a 5 traducciones aprobadas por entrada (`N_OBJETIVO`/`N_MAX`), se necesitan unas 20.000–33.000 entradas, que se cargan por partes.
