/**
 * Textos de los frames 02 y 06 del Figma.
 *
 * - CONSENT_POINTS: pantalla 02 · Consentimiento informado (3 puntos).
 * - PRIVACY_POINTS: pantalla 06 · Consentimiento y privacidad (3 puntos).
 * Si el texto cambia, subir CONSENT_VERSION en services/types.ts.
 */
export const CONSENT_POINTS = [
  {
    titulo: 'Solo para investigación',
    texto: 'Tus traducciones y audios se usarán para investigar tecnologías del lenguaje.',
  },
  {
    titulo: 'Conocimiento abierto',
    texto: 'El dataset será abierto bajo la licencia CC-BY 4.0. Podrá compartirse con atribución.',
  },
  {
    titulo: 'Tu identidad, anónima',
    texto: 'No publicaremos tu nombre ni tu correo. Tu voz sí formará parte del dataset.',
  },
] as const

export const PRIVACY_POINTS = [
  {
    titulo: 'Participación voluntaria',
    texto: 'Colaboras por decisión propia. Puedes dejar de participar cuando quieras, sin ninguna penalización.',
  },
  {
    titulo: 'Uso estrictamente científico',
    texto: 'Tus textos y voces se usarán solo para investigar tecnologías del lenguaje.',
  },
  {
    titulo: 'Ciencia abierta',
    texto: 'Los datos se publicarán en repositorios de ciencia abierta bajo la licencia CC-BY 4.0.',
  },
] as const

export const VOLUNTARY_TITLE = 'Participar es voluntario'
export const VOLUNTARY_TEXT =
  'Puedes dejar de colaborar en cualquier momento, sin ninguna penalización.'
export const IDENTITY_TEXT =
  'Se utiliza un código anónimo (UUID). Tu nombre y correo de Google nunca se publican ni se vinculan a tus audios.'
export const WITHDRAW_TEXT =
  'Puedes retirar tu consentimiento en cualquier momento escribiendo al equipo de investigación.'
