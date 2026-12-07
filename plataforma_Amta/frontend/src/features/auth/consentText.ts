/**
 * Texto del consentimiento v1.0 (requirements.md F1.2, PRD §9 y arquitectura v2.3):
 * participación voluntaria con compensación acordada y derecho a retirarse.
 * Si este texto cambia, subir CONSENT_VERSION en services/types.ts.
 */
export const CONSENT_POINTS = [
  {
    titulo: 'Participación voluntaria',
    texto:
      'Colaboras por decisión propia y recibes una compensación según lo acordado con el equipo. Puedes dejar de participar cuando quieras, sin ninguna penalización.',
  },
  {
    titulo: 'Solo para investigación',
    texto:
      'Tus traducciones y audios se usarán solo para investigar tecnologías del lenguaje: traducción automática (NMT) y reconocimiento de voz (ASR).',
  },
  {
    titulo: 'Conocimiento abierto',
    texto: 'El dataset se publicará en repositorios de ciencia abierta bajo la licencia CC-BY 4.0, con atribución.',
  },
  {
    titulo: 'Tu identidad, anónima',
    texto:
      'Usamos un código anónimo (UUID). Tu nombre y tu correo de Google nunca se publican ni se vinculan a tus audios. Tu voz sí formará parte del dataset.',
  },
] as const
