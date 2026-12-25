import test from 'node:test';
import assert from 'node:assert/strict';
import { checkTextModeration } from '../src/moderation/filter.js';

test('bloquea groserías directas, con acentos y modismos de Nicaragua', () => {
  const blocked = [
    'Son unos hijueputas',
    'Qué hp servicio',
    'Malparido negocio',
    'Sos un cerote',
    'Careverga todos',
    'Son una bola de estafadores',
    'Ojalá quiebren en 2027',
    'Muéranse todos',
    'Qué porquería de lugar',
    'Estúpidos e imbéciles',
    'Pésimo servicio, no compren aquí',
    'Mala atención y me estafaron',
    'No les recomiendo este lugar',
  ];

  for (const sample of blocked) {
    const res = checkTextModeration(sample);
    assert.equal(res.ok, false, `Debió bloquear: "${sample}"`);
  }
});

test('bloquea leetspeak, repeticiones, separadores y caracteres invisibles', () => {
  const obfuscated = [
    'm13rd444 total',
    'puuuutooo',
    'p.u.t.o',
    'p u t o',
    'm-i-e-r-d-a',
    'v\u200Be\u200Br\u200Bg\u200Ba',
    'c4r3v3rg@',
    'h1ju3pu74',
    'p3nd3j0',
    'l@dr0n3s',
  ];

  for (const sample of obfuscated) {
    const res = checkTextModeration(sample);
    assert.equal(res.ok, false, `Debió bloquear ofuscado: "${sample}"`);
  }
});

test('bloquea URLs, correos, teléfonos y spam', () => {
  const spam = [
    'Visiten https://spam.com',
    'Entra a www.oferta.xyz',
    'Escríbeme a prueba@ejemplo.com',
    'Llama al 8888-9999 ahora',
    'wa.me/50588889999',
    'aaaaaaaaaaaaaaa',
    '   ',
    '😂😂😂😂',
  ];

  for (const sample of spam) {
    const res = checkTextModeration(sample);
    assert.equal(res.ok, false, `Debió bloquear spam: "${sample}"`);
  }
});

test('no genera falsos positivos con palabras normales ni elogios nicaragüenses', () => {
  const safe = [
    'Me arreglaron la computadora rapidísimo, ¡mil gracias!',
    'Sin disputar nada, son el mejor café de Managua.',
    'Tienen una excelente reputación por su asistencia.',
    '¡Qué brutal quedó el pedido de Navidad, se lucieron!',
    'Tuanis la atención todo el año, feliz 2027.',
    'Qué chiva su tienda, siempre vuelvo con mi familia.',
    'Gracias por todo el esfuerzo en 2026, éxitos.',
    '¡De toque el envío! Un abrazo a todo el equipo.',
  ];

  for (const sample of safe) {
    const res = checkTextModeration(sample);
    assert.equal(res.ok, true, `Falso positivo en: "${sample}" (razón: ${res.reason})`);
  }
});
