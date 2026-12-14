// Iconos de lo que pide el cuestionario de seguimiento (C11 §5.1): trazo 24×24.
// Los usan la vista previa del alta (C11-01) y, después, la tarjeta y el formulario del cliente (C11-04).
export const CHECKIN_ICON = {
  sleep:      'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
  energy:     'M13 2 4 14h7l-1 8 9-12h-7z',
  stress:     'M3 12h3l3-7 4 14 3-7h5',
  soreness:   'M12 3v4M12 17v4M3 12h4M17 12h4M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  mood:       'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.5 14.5s1.3 1.5 3.5 1.5 3.5-1.5 3.5-1.5M9 9.5h.01M15 9.5h.01',
  bodyWeight: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM9 9a3 3 0 0 1 6 0',
};

/** Lo que pregunta por omisión, en el orden en que se enseña. */
export const CHECKIN_ITEMS = ['sleep', 'energy', 'stress', 'soreness', 'mood', 'bodyWeight'];
