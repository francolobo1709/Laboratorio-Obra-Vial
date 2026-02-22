require('dotenv').config();
const { Telegraf, Markup } = require('telegraf');
const { GoogleSpreadsheet } = require('google-spreadsheet');
const { JWT } = require('google-auth-library');
const credenciales = require('./credenciales.json');
const { HttpsProxyAgent } = require('https-proxy-agent');
const { SocksProxyAgent } = require('socks-proxy-agent');

// --- 1. CONFIGURACIÓN DE CONEXIÓN Y GOOGLE SHEETS ---
const serviceAccountAuth = new JWT({
  email: credenciales.client_email,
  key: credenciales.private_key,
  scopes: ['https://www.googleapis.com/auth/spreadsheets'],
});

// 📁 LOS 4 IDs DE TUS PLANILLAS
const SHEET_IDS = {
    'SUELOS': '1nJKyliY7jtiZvA4lf2D-ncuSfxZcpCzyVgBWpIyQ7hg',
    'GRANULARES_GRANU': '1TAX4-fy9b8_qRmL0fdbxCxkWz5T708fEaG8lG3UHZkk',      // Planilla de Granulometría Base
    'GRANULARES_PROCTOR': '1sfB4udOq489VxgLCV7K5_Bog6z0UL1otcVH0dapGwHA',    // Planilla de Proctor y Densidades Base
    'ASFALTOS': '1ARrZ5xeqBMqj0pYV2VDq3eEec8GYWeR7rzu0PXKBuRg'
};

// --- CONFIGURACIÓN DE PROXY ---
let botOptions = {};
if (process.env.PROXY_URL) {
  console.log(`🌐 Usando proxy: ${process.env.PROXY_URL}`);
  const agent = process.env.PROXY_URL.startsWith('socks') 
    ? new SocksProxyAgent(process.env.PROXY_URL)
    : new HttpsProxyAgent(process.env.PROXY_URL);
  
  botOptions = { telegram: { agent } };
}

const bot = new Telegraf(process.env.BOT_TOKEN, botOptions);
const session = {}; 

// --- 2. CONSTANTES DE LABORATORIO ---
const CONS_CONO = 419;        
const CONS_DENS_ARENA = 1496; 

const TABLA_GOLPES = {
    16: 20, 17: 19, 18: 19, 19: 18, 20: 18, 21: 17, 22: 17, 23: 16, 24: 16, 25: 15,
    26: 15, 27: 15, 28: 14, 29: 14, 30: 14, 31: 13, 32: 13, 33: 13, 34: 12, 35: 12,
    36: 12, 37: 12, 38: 11, 39: 11, 40: 11, 41: 49, 42: 48, 43: 47, 44: 46, 45: 45,
    46: 44, 47: 44, 48: 43, 49: 42, 50: 41, 51: 41, 52: 40, 53: 39, 54: 38, 55: 38,
    56: 37, 57: 37, 58: 36, 59: 35, 60: 35, 61: 34, 62: 34, 63: 33, 64: 33, 65: 32,
    66: 32, 67: 31, 68: 31, 69: 30, 70: 30
};

function obtenerGolpes(llCorregido) {
    const val = Math.round(llCorregido);
    return TABLA_GOLPES[val] || "S/D"; 
}

// 📏 LÍMITES GRANULOMÉTRICOS (Huso Base Granular) - [Min, Max]
const LIMITES_GRANULARES = {
    '1_1/2': [100, 100],
    '1': [70, 100],
    '3/4': [60, 90],
    '3/8': [50, 75],
    'N4': [40, 60],
    'N10': [30, 50],
    'N40': [15, 30],
    'N200': [5, 15]
};

function evaluarHuso(tamiz, valor) {
    const [min, max] = LIMITES_GRANULARES[tamiz];
    return (valor >= min && valor <= max) ? '✅ CUMPLE' : '❌ NO CUMPLE';
}

// =============================================================================
// --- 3. MENÚ PRINCIPAL Y NAVEGACIÓN ---
// =============================================================================

bot.command('menu', (ctx) => mostrarMenuPrincipal(ctx));
bot.command('cancelar', (ctx) => {
    delete session[ctx.chat.id];
    ctx.reply('❌ *Operación cancelada*\n\nUsá /menu para volver a empezar.', { parse_mode: 'Markdown' });
});

function mostrarMenuPrincipal(ctx) {
    const mensaje = '🏗️ *LABORATORIO VIAL*\nSeleccioná una categoría:';
    const teclado = Markup.inlineKeyboard([
        [Markup.button.callback('🟤 1) MATERIALES SUELOS', 'menu_suelos')],
        [Markup.button.callback('🪨 2) MATERIALES GRANULARES', 'menu_granulares')],
        [Markup.button.callback('🛣️ 3) MATERIALES ASFALTOS', 'menu_asfaltos')],
        [Markup.button.callback('🧱 4) MATERIALES HORMIGONES', 'menu_hormigones')],
        [Markup.button.callback('❌ Salir', 'salir_bot')]
    ]);

    if (ctx.updateType === 'callback_query') {
        return ctx.editMessageText(mensaje, { parse_mode: 'Markdown', ...teclado });
    } else {
        return ctx.reply(mensaje, { parse_mode: 'Markdown', ...teclado });
    }
}

// --- SUBMENÚS ---
bot.action('menu_suelos', (ctx) => {
    session[ctx.chat.id] = { material: 'SUELOS' }; 
    ctx.editMessageText('🟤 *MATERIALES SUELOS*\nSeleccioná un ensayo:',
        { parse_mode: 'Markdown', ...Markup.inlineKeyboard([
            [Markup.button.callback('📊 1) Granulometría y Límites', 'inicio_granu_suelos')], 
            [Markup.button.callback('🚜 2) Proctor y Densidades', 'inicio_proctor_densidad')],
            [Markup.button.callback('⬅️ Volver', 'volver_menu'), Markup.button.callback('❌ Salir', 'salir_bot')]
        ])}
    );
});

bot.action('menu_granulares', (ctx) => {
    session[ctx.chat.id] = { material: 'GRANULARES' }; 
    ctx.editMessageText('🪨 *MATERIALES GRANULARES*\nSeleccioná un ensayo:',
        { parse_mode: 'Markdown', ...Markup.inlineKeyboard([
            [Markup.button.callback('📊 1) Granulometría (Vía Seca/Húmeda)', 'inicio_granu_granulares')],
            [Markup.button.callback('🚜 2) Proctor y Densidades', 'inicio_proctor_densidad')],
            [Markup.button.callback('⬅️ Volver', 'volver_menu'), Markup.button.callback('❌ Salir', 'salir_bot')]
        ])}
    );
});

bot.action('menu_asfaltos', (ctx) => {
    session[ctx.chat.id] = { material: 'ASFALTOS' }; 
    ctx.editMessageText('🛣️ *MATERIALES ASFALTOS*\nSeleccioná un ensayo:',
         { parse_mode: 'Markdown', ...Markup.inlineKeyboard([
            [Markup.button.callback('🔥 1) Marshall (Estab. y Fluencia)', 'inicio_asf_marshall')],
            [Markup.button.callback('🧪 2) Extracción (Abson)', 'inicio_asf_abson')],
            [Markup.button.callback('🚜 3) Densidades (Testigos)', 'inicio_asf_densidad')],
            [Markup.button.callback('⬅️ Volver', 'volver_menu'), Markup.button.callback('❌ Salir', 'salir_bot')]
        ])}
    );
});

bot.action('menu_hormigones', (ctx) => {
    ctx.answerCbQuery('Módulo en desarrollo 🚧');
    ctx.editMessageText('🧱 *MATERIALES HORMIGONES*\nEste módulo estará disponible próximamente.',
         { parse_mode: 'Markdown', ...Markup.inlineKeyboard([
            [Markup.button.callback('⬅️ Volver', 'volver_menu'), Markup.button.callback('❌ Salir', 'salir_bot')]
        ])}
    );
});

bot.action('volver_menu', (ctx) => mostrarMenuPrincipal(ctx));

bot.action('salir_bot', (ctx) => {
    delete session[ctx.chat.id];
    ctx.editMessageText('👋 *¡Hasta luego!*\n\nGracias por usar el Bot de Laboratorio Vial.\n\nUsá /menu cuando necesites realizar un ensayo.', { parse_mode: 'Markdown' });
});

// --- HANDLERS DE BOTONES DE LADO ---
bot.action('lado_D', (ctx) => {
    const estado = session[ctx.chat.id];
    if (estado && estado.step === 'PEDIR_LADO') {
        estado.datos.lado = 'D';
        estado.step = 'PEDIR_ARENA_TOTAL';
        ctx.editMessageText('⚖️ *Arena Total*\n\nIngresá el peso total de arena (grs).\nEj: 3000', { parse_mode: 'Markdown' });
    }
});

bot.action('lado_I', (ctx) => {
    const estado = session[ctx.chat.id];
    if (estado && estado.step === 'PEDIR_LADO') {
        estado.datos.lado = 'I';
        estado.step = 'PEDIR_ARENA_TOTAL';
        ctx.editMessageText('⚖️ *Arena Total*\n\nIngresá el peso total de arena (grs).\nEj: 3000', { parse_mode: 'Markdown' });
    }
});

// --- HANDLERS DE BOTONES PARA MARSHALL ---
bot.action('lado_marshall_D', (ctx) => {
    const estado = session[ctx.chat.id];
    if (estado && estado.step === 'PEDIR_LADO_MARSHALL') {
        estado.datos.lado = 'D';
        estado.step = 'PEDIR_ESPESOR_M';
        ctx.editMessageText('📏 *Espesor*\n\nIngresá el espesor de la briqueta (mm).\nEj: 50', { parse_mode: 'Markdown' });
    }
});

bot.action('lado_marshall_I', (ctx) => {
    const estado = session[ctx.chat.id];
    if (estado && estado.step === 'PEDIR_LADO_MARSHALL') {
        estado.datos.lado = 'I';
        estado.step = 'PEDIR_ESPESOR_M';
        ctx.editMessageText('📏 *Espesor*\n\nIngresá el espesor de la briqueta (mm).\nEj: 50', { parse_mode: 'Markdown' });
    }
});

// --- HANDLERS DE BOTONES PARA ABSON ---
bot.action('lado_abson_D', (ctx) => {
    const estado = session[ctx.chat.id];
    if (estado && estado.step === 'PEDIR_LADO_ABSON') {
        estado.datos.lado = 'D';
        estado.step = 'PEDIR_P_FILTRO_A';
        ctx.editMessageText('📄 *Peso del Filtro*\n\nIngresá el peso del filtro (grs).\nEj: 15', { parse_mode: 'Markdown' });
    }
});

bot.action('lado_abson_I', (ctx) => {
    const estado = session[ctx.chat.id];
    if (estado && estado.step === 'PEDIR_LADO_ABSON') {
        estado.datos.lado = 'I';
        estado.step = 'PEDIR_P_FILTRO_A';
        ctx.editMessageText('📄 *Peso del Filtro*\n\nIngresá el peso del filtro (grs).\nEj: 15', { parse_mode: 'Markdown' });
    }
});

// --- HANDLERS DE BOTONES PARA DENSIDADES TESTIGOS ---
bot.action('lado_testigo_D', (ctx) => {
    const estado = session[ctx.chat.id];
    if (estado && estado.step === 'PEDIR_LADO_TESTIGO') {
        estado.datos.lado = 'D';
        estado.step = 'PEDIR_TESTIGO_N';
        ctx.editMessageText('🔢 *Testigo N°*\n\nIngresá el número de testigo.\nEj: 5', { parse_mode: 'Markdown' });
    }
});

bot.action('lado_testigo_I', (ctx) => {
    const estado = session[ctx.chat.id];
    if (estado && estado.step === 'PEDIR_LADO_TESTIGO') {
        estado.datos.lado = 'I';
        estado.step = 'PEDIR_TESTIGO_N';
        ctx.editMessageText('🔢 *Testigo N°*\n\nIngresá el número de testigo.\nEj: 5', { parse_mode: 'Markdown' });
    }
});

// --- INICIADORES DE FLUJOS ---
bot.action('inicio_granu_suelos', (ctx) => {
    session[ctx.chat.id] = { ...session[ctx.chat.id], flow: 'GRANU_SUELOS', step: 'PESO_TOTAL', datos: {} };
    ctx.editMessageText(`📊 *Granulometría y Límites (SUELOS)*\n\nIngresá el **Peso Seco Total** de la muestra (grs).\nEj: 1500`, { parse_mode: 'Markdown' });
});

bot.action('inicio_granu_granulares', (ctx) => {
    session[ctx.chat.id] = { ...session[ctx.chat.id], flow: 'GRANU_GRANULARES', step: 'PESO_GRUESO', datos: {} };
    ctx.editMessageText(`🪨 *Granulometría (GRANULARES)*\n\n1️⃣ **Vía Seca (Fracción Gruesa)**\nIngresá el **Peso Seco Total** de la muestra (grs).\nEj: 5000`, { parse_mode: 'Markdown' });
});

bot.action('inicio_proctor_densidad', (ctx) => {
    const material = session[ctx.chat.id]?.material || 'NO DEFINIDO';
    session[ctx.chat.id] = { ...session[ctx.chat.id], flow: 'DENSIDAD', step: 'PEDIR_DMS', datos: {} };
    ctx.editMessageText(`🚜 *Densidad de Campo* (${material})\n\nIngresá la **Densidad Máxima (D.M.S.)** de referencia.\nEj: 1855`, { parse_mode: 'Markdown' });
});

bot.action('inicio_asf_marshall', (ctx) => {
    session[ctx.chat.id] = { ...session[ctx.chat.id], flow: 'ASF_MARSHALL', step: 'PEDIR_PROG_M', datos: {} };
    ctx.editMessageText(`🔥 *Ensayo Marshall*\n\n📍 Ingresá la **Progresiva**.\nEj: 12500`, { parse_mode: 'Markdown' });
});

bot.action('inicio_asf_abson', (ctx) => {
    session[ctx.chat.id] = { ...session[ctx.chat.id], flow: 'ASF_ABSON', step: 'PEDIR_PROG_A', datos: {} };
    ctx.editMessageText(`🧪 *Extracción Abson*\n\n📍 Ingresá la **Progresiva**.\nEj: 12500`, { parse_mode: 'Markdown' });
});

bot.action('inicio_asf_densidad', (ctx) => {
    session[ctx.chat.id] = { ...session[ctx.chat.id], flow: 'ASF_DENSIDAD', step: 'PEDIR_DENSIDAD_MARSHALL', datos: {} };
    ctx.editMessageText(`🚜 *Densidades de Asfalto (Testigos)*\n\nIngresá la **Densidad Marshall de Referencia** (Kg/m³).\nEj: 2350`, { parse_mode: 'Markdown' });
});


// =============================================================================
// --- 4. LÓGICA DE PROCESAMIENTO DE TEXTO (MÁQUINA DE ESTADOS) ---
// =============================================================================

bot.on('text', async (ctx) => {
    const estado = session[ctx.chat.id];
    if (!estado) return;

    // -------------------------------------------------------------------------
    // FLUJO: GRANULOMETRÍA Y LÍMITES (SUELOS)
    // -------------------------------------------------------------------------
    if (estado.flow === 'GRANU_SUELOS') {
        if (estado.step === 'PESO_TOTAL') {
            const peso = parseFloat(ctx.message.text);
            if (isNaN(peso)) return ctx.reply('❌ Error: Ingresá solo números.');
            
            estado.datos.pesoTotal = peso;
            estado.datos.retenidos = [];
            estado.step = 'RET_3_8';
            return ctx.reply(`✅ Peso Total: ${peso}g\n\n📊 *Retenidos Secos*\n\n🔹 Tamiz 3/8"\nIngresá el peso retenido (grs).\nEj: 0`, { parse_mode: 'Markdown' });
        }

        if (estado.step === 'RET_3_8') {
            const ret = parseFloat(ctx.message.text);
            if (isNaN(ret)) return ctx.reply('❌ Solo números.');
            estado.datos.retenidos[0] = ret;
            estado.step = 'RET_4';
            return ctx.reply('🔹 Tamiz #4\nIngresá el peso retenido (grs).\nEj: 50', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'RET_4') {
            const ret = parseFloat(ctx.message.text);
            if (isNaN(ret)) return ctx.reply('❌ Solo números.');
            estado.datos.retenidos[1] = ret;
            estado.step = 'RET_10';
            return ctx.reply('🔹 Tamiz #10\nIngresá el peso retenido (grs).\nEj: 120', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'RET_10') {
            const ret = parseFloat(ctx.message.text);
            if (isNaN(ret)) return ctx.reply('❌ Solo números.');
            estado.datos.retenidos[2] = ret;
            estado.step = 'RET_40';
            return ctx.reply('🔹 Tamiz #40\nIngresá el peso retenido (grs).\nEj: 300', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'RET_40') {
            const ret = parseFloat(ctx.message.text);
            if (isNaN(ret)) return ctx.reply('❌ Solo números.');
            estado.datos.retenidos[3] = ret;
            estado.step = 'RET_200';
            return ctx.reply('🔹 Tamiz #200\nIngresá el peso retenido (grs).\nEj: 650', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'RET_200') {
            const ret = parseFloat(ctx.message.text);
            if (isNaN(ret)) return ctx.reply('❌ Solo números.');
            estado.datos.retenidos[4] = ret;

            const total = estado.datos.pesoTotal;
            const acum40 = estado.datos.retenidos[0] + estado.datos.retenidos[1] + estado.datos.retenidos[2] + estado.datos.retenidos[3];
            const acum200 = acum40 + estado.datos.retenidos[4];

            const pasa40 = ((total - acum40) / total) * 100;
            const pasa200 = ((total - acum200) / total) * 100;

            estado.datos.pasa40 = pasa40.toFixed(1);
            estado.datos.pasa200 = pasa200.toFixed(1);

            estado.step = 'LIMITE_LIQUIDO';
            return ctx.reply(`📉 *Granulometría Calculada*\n🔹 % Pasa #40: **${estado.datos.pasa40}%**\n🔹 % Pasa #200: **${estado.datos.pasa200}%**\n\n2️⃣ *Límites de Atterberg*\n\n💧 Límite Líquido (LL)\nIngresá el valor.\nEj: 25`, { parse_mode: 'Markdown' });
        }

        if (estado.step === 'LIMITE_LIQUIDO') {
            const ll = parseFloat(ctx.message.text);
            if (isNaN(ll)) return ctx.reply('❌ Solo números.');
            estado.datos.ll = ll;
            estado.step = 'LIMITE_PLASTICO';
            return ctx.reply('🧱 Límite Plástico (LP)\nIngresá el valor.\nEj: 18', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'LIMITE_PLASTICO') {
            const lp = parseFloat(ctx.message.text);
            if (isNaN(lp)) return ctx.reply('❌ Solo números.');

            const ll = estado.datos.ll;
            const ip = (ll - lp).toFixed(1);
            const llCorregido = (ll * (estado.datos.pasa40 / 100)).toFixed(1);
            const golpes = obtenerGolpes(llCorregido);

            try {
                const doc = new GoogleSpreadsheet(SHEET_IDS['SUELOS'], serviceAccountAuth);
                await doc.loadInfo();
                const sheet = doc.sheetsByIndex[0]; // Hoja 0 de Suelos

                await sheet.addRow({
                    'Fecha': new Date().toLocaleDateString(),
                    'Peso Total': estado.datos.pesoTotal,
                    '% Pasa #40': estado.datos.pasa40,
                    '% Pasa #200': estado.datos.pasa200,
                    'LL': ll, 'IP': ip, 'LL Corregido': llCorregido,
                    'Golpes (Tabla)': golpes, 'Estado': 'Interpretado'
                });

                ctx.reply(`🎉 *Interpretación Finalizada (SUELOS)*\n\n┏━━━━━━━━━━━━━━━━━━━━━━━━━━┓\n┃ 📊 *GRANULOMETRÍA*\n┣━━━━━━━━━━━━━━━━━━━━━━━━━━\n┃ % Pasa #40: ${estado.datos.pasa40}%\n┃ % Pasa #200: ${estado.datos.pasa200}%\n┃\n┃ 💧 *LÍMITES*\n┣━━━━━━━━━━━━━━━━━━━━━━━━━━\n┃ LL: ${ll}\n┃ LP: ${lp}\n┃ IP: ${ip}\n┃ LL Corregido: **${llCorregido}**\n┃\n┃ 🔨 *ENSAYO*\n┣━━━━━━━━━━━━━━━━━━━━━━━━━━\n┃ Golpes: **${golpes}**\n┗━━━━━━━━━━━━━━━━━━━━━━━━━━┛\n\n💾 _Guardado en la planilla de Suelos._`, { parse_mode: 'Markdown' });
            } catch (e) {
                console.error(e);
                ctx.reply('❌ Error guardando en Excel. Revisá el ID y permisos.');
            }
            delete session[ctx.chat.id];
        }
    }

    // -------------------------------------------------------------------------
    // FLUJO: GRANULOMETRÍA (GRANULARES - VÍA SECA Y HÚMEDA)
    // -------------------------------------------------------------------------
    if (estado.flow === 'GRANU_GRANULARES') {
        if (estado.step === 'PESO_GRUESO') {
            estado.datos.pesoTotal = parseFloat(ctx.message.text);
            if (isNaN(estado.datos.pesoTotal)) return ctx.reply('❌ Solo números.');
            estado.datos.retGruesos = [];
            estado.step = 'RET_1_12';
            return ctx.reply(`✅ Peso Total: ${estado.datos.pesoTotal}g\n\n📊 *Vía Seca - Retenidos Gruesos*\n\n🔹 Tamiz 1 1/2"\nIngresá el peso retenido (grs).\nEj: 0`, { parse_mode: 'Markdown' });
        }

        if (estado.step === 'RET_1_12') {
            const ret = parseFloat(ctx.message.text);
            if (isNaN(ret)) return ctx.reply('❌ Solo números.');
            estado.datos.retGruesos[0] = ret;
            estado.step = 'RET_1';
            return ctx.reply('🔹 Tamiz 1"\nIngresá el peso retenido (grs).\nEj: 450', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'RET_1') {
            const ret = parseFloat(ctx.message.text);
            if (isNaN(ret)) return ctx.reply('❌ Solo números.');
            estado.datos.retGruesos[1] = ret;
            estado.step = 'RET_3_4';
            return ctx.reply('🔹 Tamiz 3/4"\nIngresá el peso retenido (grs).\nEj: 600', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'RET_3_4') {
            const ret = parseFloat(ctx.message.text);
            if (isNaN(ret)) return ctx.reply('❌ Solo números.');
            estado.datos.retGruesos[2] = ret;
            estado.step = 'RET_3_8_G';
            return ctx.reply('🔹 Tamiz 3/8"\nIngresá el peso retenido (grs).\nEj: 800', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'RET_3_8_G') {
            const ret = parseFloat(ctx.message.text);
            if (isNaN(ret)) return ctx.reply('❌ Solo números.');
            estado.datos.retGruesos[3] = ret;
            estado.step = 'RET_4_G';
            return ctx.reply('🔹 Tamiz #4\nIngresá el peso retenido (grs).\nEj: 1200', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'RET_4_G') {
            const ret = parseFloat(ctx.message.text);
            if (isNaN(ret)) return ctx.reply('❌ Solo números.');
            estado.datos.retGruesos[4] = ret;
            
            const acum4 = estado.datos.retGruesos.reduce((a, b) => a + b, 0);
            estado.datos.pasa4_porcentaje = ((estado.datos.pesoTotal - acum4) / estado.datos.pesoTotal) * 100;

            estado.step = 'PESO_FINO_INICIAL';
            return ctx.reply(`📉 Pasa #4: **${estado.datos.pasa4_porcentaje.toFixed(1)}%**\n\n2️⃣ *Vía Húmeda - Fracción Fina*\n\nDel material que pasó #4, tomaste una muestra para lavar.\n\n💧 Peso Seco ANTES de lavar\nIngresá el peso (grs).\nEj: 500`, { parse_mode: 'Markdown' });
        }

        if (estado.step === 'PESO_FINO_INICIAL') {
            estado.datos.pesoFinoInicial = parseFloat(ctx.message.text);
            if (isNaN(estado.datos.pesoFinoInicial)) return ctx.reply('❌ Solo números.');
            estado.step = 'PESO_FINO_LAVADO';
            return ctx.reply('🧼 Peso Seco DESPUÉS de lavar\nIngresá el peso (grs).\nEj: 450', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'PESO_FINO_LAVADO') {
            estado.datos.pesoFinoLavado = parseFloat(ctx.message.text);
            if (isNaN(estado.datos.pesoFinoLavado)) return ctx.reply('❌ Solo números.');
            estado.datos.retFinos = [];
            estado.step = 'RET_10_F';
            return ctx.reply(`✅ Material lavado registrado.\n\n📊 *Retenidos Secos (Fracci ón Fina)*\n\n🔹 Tamiz #10\nIngresá el peso retenido (grs).\nEj: 80`, { parse_mode: 'Markdown' });
        }

        if (estado.step === 'RET_10_F') {
            const ret = parseFloat(ctx.message.text);
            if (isNaN(ret)) return ctx.reply('❌ Solo números.');
            estado.datos.retFinos[0] = ret;
            estado.step = 'RET_40_F';
            return ctx.reply('🔹 Tamiz #40\nIngresá el peso retenido (grs).\nEj: 150', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'RET_40_F') {
            const ret = parseFloat(ctx.message.text);
            if (isNaN(ret)) return ctx.reply('❌ Solo números.');
            estado.datos.retFinos[1] = ret;
            estado.step = 'RET_200_F';
            return ctx.reply('🔹 Tamiz #200\nIngresá el peso retenido (grs).\nEj: 120', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'RET_200_F') {
            const retFinos = estado.datos.retFinos;
            retFinos[2] = parseFloat(ctx.message.text);
            if (isNaN(retFinos[2])) return ctx.reply('❌ Solo números.');

            // Cálculos Vía Seca
            const p = estado.datos.pesoTotal;
            const rG = estado.datos.retGruesos;
            
            const pasa_1_12 = ((p - rG[0]) / p) * 100;
            const pasa_1 = ((p - (rG[0]+rG[1])) / p) * 100;
            const pasa_34 = ((p - (rG[0]+rG[1]+rG[2])) / p) * 100;
            const pasa_38 = ((p - (rG[0]+rG[1]+rG[2]+rG[3])) / p) * 100;
            const pasa_N4 = estado.datos.pasa4_porcentaje;

            // Cálculos Vía Húmeda (Empalme)
            const factorEmpalme = pasa_N4 / 100;
            const ret_N10_parcial = (retFinos[0] / estado.datos.pesoFinoInicial) * 100;
            const pasa_N10 = pasa_N4 - (ret_N10_parcial * factorEmpalme);

            const ret_N40_parcial = (retFinos[1] / estado.datos.pesoFinoInicial) * 100;
            const pasa_N40 = pasa_N10 - (ret_N40_parcial * factorEmpalme);

            const materialPerdidoLavado = estado.datos.pesoFinoInicial - estado.datos.pesoFinoLavado;
            const materialPasa200Fisico = estado.datos.pesoFinoLavado - (retFinos[0] + retFinos[1] + retFinos[2]);
            const pasa_N200_parcial = ((materialPerdidoLavado + materialPasa200Fisico) / estado.datos.pesoFinoInicial) * 100;
            const pasa_N200 = pasa_N200_parcial * factorEmpalme;

            // Evaluación de Husos
            const eval_1_12 = evaluarHuso('1_1/2', pasa_1_12);
            const eval_1 = evaluarHuso('1', pasa_1);
            const eval_34 = evaluarHuso('3/4', pasa_34);
            const eval_38 = evaluarHuso('3/8', pasa_38);
            const eval_N4 = evaluarHuso('N4', pasa_N4);
            const eval_N10 = evaluarHuso('N10', pasa_N10);
            const eval_N40 = evaluarHuso('N40', pasa_N40);
            const eval_N200 = evaluarHuso('N200', pasa_N200);

            try {
                // Aca usamos el ID específico de la Granulometría de Granulares
                const doc = new GoogleSpreadsheet(SHEET_IDS['GRANULARES_GRANU'], serviceAccountAuth);
                await doc.loadInfo();
                const sheet = doc.sheetsByIndex[0]; 

                await sheet.addRow({
                    'Fecha': new Date().toLocaleDateString(),
                    '% Pasa 1 1/2"': pasa_1_12.toFixed(1), 'Estado 1 1/2"': eval_1_12,
                    '% Pasa 1"': pasa_1.toFixed(1), 'Estado 1"': eval_1,
                    '% Pasa 3/4"': pasa_34.toFixed(1), 'Estado 3/4"': eval_34,
                    '% Pasa 3/8"': pasa_38.toFixed(1), 'Estado 3/8"': eval_38,
                    '% Pasa #4': pasa_N4.toFixed(1), 'Estado #4': eval_N4,
                    '% Pasa #10': pasa_N10.toFixed(1), 'Estado #10': eval_N10,
                    '% Pasa #40': pasa_N40.toFixed(1), 'Estado #40': eval_N40,
                    '% Pasa #200': pasa_N200.toFixed(1), 'Estado #200': eval_N200
                });

                ctx.reply(`📊 *Resultados Base Granular*\n\n┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓\n┃ *TAMIZ    % PASA    ESTADO*\n┣━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n┃ 1 1/2"   ${pasa_1_12.toFixed(1).padEnd(8)} ${eval_1_12}\n┃ 1"       ${pasa_1.toFixed(1).padEnd(8)} ${eval_1}\n┃ 3/4"     ${pasa_34.toFixed(1).padEnd(8)} ${eval_34}\n┃ 3/8"     ${pasa_38.toFixed(1).padEnd(8)} ${eval_38}\n┃ #4       ${pasa_N4.toFixed(1).padEnd(8)} ${eval_N4}\n┃ #10      ${pasa_N10.toFixed(1).padEnd(8)} ${eval_N10}\n┃ #40      ${pasa_N40.toFixed(1).padEnd(8)} ${eval_N40}\n┃ #200     ${pasa_N200.toFixed(1).padEnd(8)} ${eval_N200}\n┗━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┛\n\n💾 _Guardado en la planilla de Granulometría._`, { parse_mode: 'Markdown' });

            } catch (e) {
                console.error(e);
                ctx.reply('❌ Error guardando en Google Sheets.');
            }
            delete session[ctx.chat.id];
        }
    }

    // -------------------------------------------------------------------------
    // FLUJO: DENSIDADES (RUTEADO A SUELOS O GRANULARES_PROCTOR)
    // -------------------------------------------------------------------------
    if (estado.flow === 'DENSIDAD') {
        if (estado.step === 'PEDIR_DMS') {
            estado.datos.dmsRef = parseFloat(ctx.message.text);
            if (isNaN(estado.datos.dmsRef)) return ctx.reply('❌ Solo números.');

            estado.step = 'PEDIR_PROG';
            return ctx.reply('📍 *Progresiva*\n\nIngresá la progresiva del ensayo.\nEj: 12500', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'PEDIR_PROG') {
            estado.datos.prog = ctx.message.text;
            estado.step = 'PEDIR_LADO';
            return ctx.reply('🔄 *Margen/Lado*\n\nSeleccioná el lado:', 
                { parse_mode: 'Markdown', 
                  ...Markup.inlineKeyboard([
                      [Markup.button.callback('➡️ Derecho (D)', 'lado_D')],
                      [Markup.button.callback('⬅️ Izquierdo (I)', 'lado_I')]
                  ])
                });
        }

        if (estado.step === 'PEDIR_ARENA_TOTAL') {
            estado.datos.arenaTot = parseFloat(ctx.message.text);
            if (isNaN(estado.datos.arenaTot)) return ctx.reply('❌ Solo números.');
            estado.step = 'PEDIR_RESTO';
            return ctx.reply('⚖️ *Resto de Arena*\n\nIngresá el resto de arena (grs).\nEj: 1153', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'PEDIR_RESTO') {
            estado.datos.resto = parseFloat(ctx.message.text);
            if (isNaN(estado.datos.resto)) return ctx.reply('❌ Solo números.');
            estado.step = 'PEDIR_P_HUMEDO';
            return ctx.reply('💧 *Peso Húmedo*\n\nIngresá el peso húmedo (grs).\nEj: 1431', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'PEDIR_P_HUMEDO') {
            estado.datos.pHumedo = parseFloat(ctx.message.text);
            if (isNaN(estado.datos.pHumedo)) return ctx.reply('❌ Solo números.');
            estado.step = 'PEDIR_P_SECO';
            return ctx.reply('🌡️ *Peso Seco*\n\nIngresá el peso seco (grs).\nEj: 1360', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'PEDIR_P_SECO') {
            const pSeco = parseFloat(ctx.message.text);
            if (isNaN(pSeco)) return ctx.reply('❌ Solo números.');
            
            const prog = estado.datos.prog, lado = estado.datos.lado, arenaTot = estado.datos.arenaTot, resto = estado.datos.resto, pHumedo = estado.datos.pHumedo;
            const arenaHoyo = arenaTot - resto - CONS_CONO;
            const densArenaGrCm3 = CONS_DENS_ARENA / 1000; 
            const volumenHoyo = arenaHoyo / densArenaGrCm3;
            const humedad = ((pHumedo - pSeco) / pSeco) * 100;
            const dSeca = (pSeco / volumenHoyo) * 1000; 
            const porcentaje = (dSeca / estado.datos.dmsRef) * 100;
            const estadoFinal = porcentaje >= 98 ? '✅ APROBADO' : '❌ RECHAZADO';

            try {
                // Decidimos qué planilla de densidad usar según el menú
                let sheetIdActivo;
                if (estado.material === 'GRANULARES') {
                    sheetIdActivo = SHEET_IDS['GRANULARES_PROCTOR'];
                } else {
                    sheetIdActivo = SHEET_IDS['SUELOS'];
                }

                const doc = new GoogleSpreadsheet(sheetIdActivo, serviceAccountAuth);
                await doc.loadInfo();
                const sheet = doc.sheetsByIndex[1]; // Suponiendo que Densidades es la Hoja 1 en ambas

                await sheet.addRow({
                    'Prog.': prog, 'Margen': lado, 'Arena total': arenaTot, 'Resto de arena': resto,
                    'Peso húmedo': pHumedo, 'Peso seco': pSeco, '% H.': humedad.toFixed(1),
                    'Densidad seca': dSeca.toFixed(0), 'Densidad maxima': estado.datos.dmsRef,
                    '% Densid. Maxima': porcentaje.toFixed(1), 'Observ.': estadoFinal,
                    'FECHA': new Date().toLocaleDateString()
                });

                ctx.reply(`📋 *Resultado Ensayo de Densidad*\n*Material: ${estado.material}*\n\n┏━━━━━━━━━━━━━━━━━━━━━━━━━━┓\n┃ 📍 *DATOS DE CAMPO*\n┣━━━━━━━━━━━━━━━━━━━━━━━━━━\n┃ Progresiva: ${prog}\n┃ Margen: ${lado}\n┃ Arena Total: ${arenaTot} g\n┃ Resto Arena: ${resto} g\n┃ Peso Húmedo: ${pHumedo} g\n┃ Peso Seco: ${pSeco} g\n┃ Humedad: ${humedad.toFixed(1)}%\n┃\n┃ 📊 *RESULTADOS*\n┣━━━━━━━━━━━━━━━━━━━━━━━━━━\n┃ D. Seca Campo: **${dSeca.toFixed(0)} kg/m³**\n┃ D. Máxima (Proctor): ${estado.datos.dmsRef} kg/m³\n┃ Compactación: **${porcentaje.toFixed(1)}%**\n┃\n┃ Estado: ${estadoFinal}\n┗━━━━━━━━━━━━━━━━━━━━━━━━━━┛\n\n💾 _Guardado exitosamente._`, { parse_mode: 'Markdown' });
            } catch (e) {
                console.error(e);
                ctx.reply('❌ Error guardando. Revisá el ID y permisos.');
            }
            delete session[ctx.chat.id];
        }
    }

    // -------------------------------------------------------------------------
    // FLUJO: ASFALTOS - MARSHALL (PASO A PASO)
    // -------------------------------------------------------------------------
    if (estado.flow === 'ASF_MARSHALL') {
        if (estado.step === 'PEDIR_PROG_M') {
            estado.datos.prog = ctx.message.text;
            estado.step = 'PEDIR_MUESTRA_M';
            return ctx.reply('🔢 *Muestra N°*\n\nIngresá el número de muestra.\nEj: 1', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'PEDIR_MUESTRA_M') {
            estado.datos.muestra = ctx.message.text;
            estado.step = 'PEDIR_LADO_MARSHALL';
            return ctx.reply('🔄 *Lado*\n\nSeleccioná el lado:', 
                { parse_mode: 'Markdown', 
                  ...Markup.inlineKeyboard([
                      [Markup.button.callback('➡️ Derecho (D)', 'lado_marshall_D')],
                      [Markup.button.callback('⬅️ Izquierdo (I)', 'lado_marshall_I')]
                  ])
                });
        }

        if (estado.step === 'PEDIR_ESPESOR_M') {
            estado.datos.espesor = parseFloat(ctx.message.text);
            if (isNaN(estado.datos.espesor)) return ctx.reply('❌ Solo números.');
            estado.step = 'PEDIR_P_AIRE_M';
            return ctx.reply('⚪ *Peso en Aire*\n\nIngresá el peso en aire (grs).\nEj: 1200', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'PEDIR_P_AIRE_M') {
            estado.datos.pAire = parseFloat(ctx.message.text);
            if (isNaN(estado.datos.pAire)) return ctx.reply('❌ Solo números.');
            estado.step = 'PEDIR_P_SUMERG_M';
            return ctx.reply('🌊 *Peso Sumergido*\n\nIngresá el peso sumergido (grs).\nEj: 680', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'PEDIR_P_SUMERG_M') {
            estado.datos.pSum = parseFloat(ctx.message.text);
            if (isNaN(estado.datos.pSum)) return ctx.reply('❌ Solo números.');
            estado.step = 'PEDIR_P_SSS_M';
            return ctx.reply('💧 *Peso S.S.S. (Saturado Superficialmente Seco)*\n\nIngresá el peso S.S.S. (grs).\nEj: 1205', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'PEDIR_P_SSS_M') {
            estado.datos.pSSS = parseFloat(ctx.message.text);
            if (isNaN(estado.datos.pSSS)) return ctx.reply('❌ Solo números.');
            estado.step = 'PEDIR_ESTAB_M';
            return ctx.reply('💪 *Estabilidad*\n\nIngresá la estabilidad (Kg).\nEj: 1100', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'PEDIR_ESTAB_M') {
            estado.datos.estab = parseFloat(ctx.message.text);
            if (isNaN(estado.datos.estab)) return ctx.reply('❌ Solo números.');
            estado.step = 'PEDIR_FLUENCIA_M';
            return ctx.reply('📏 *Fluencia*\n\nIngresá la fluencia (mm).\nEj: 3.2', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'PEDIR_FLUENCIA_M') {
            const fluencia = parseFloat(ctx.message.text);
            if (isNaN(fluencia)) return ctx.reply('❌ Solo números.');

            const { prog, muestra, lado, espesor, pAire, pSum, pSSS, estab } = estado.datos;
            const volumen = pSSS - pSum;
            const densidad = (pAire / volumen) * 1000;
            const relacionEF = estab / fluencia;

            try {
                const doc = new GoogleSpreadsheet(SHEET_IDS['ASFALTOS'], serviceAccountAuth);
                await doc.loadInfo();
                const sheet = doc.sheetsByIndex[0];

                await sheet.addRow({
                    'Progresiva': prog, 'Muestra N°': muestra, 'Lado': lado, 'Espesor (mm)': espesor,
                    'Peso Aire (grs)': pAire, 'Peso Sumerg. (grs)': pSum, 'Peso S.S.S. (grs)': pSSS,
                    'Volumen (cm3)': volumen.toFixed(1), 'Densidad (Kg/m3)': densidad.toFixed(0),
                    'Estabilidad (Kg)': estab, 'Fluencia (mm)': fluencia, 'Relacion E/F': relacionEF.toFixed(1)
                });

                ctx.reply(`🔥 *Ensayo Marshall - Resultados*\n\n┏━━━━━━━━━━━━━━━━━━━━━━━━━━┓\n┃ 📍 *IDENTIFICACIÓN*\n┣━━━━━━━━━━━━━━━━━━━━━━━━━━\n┃ Progresiva: ${prog}\n┃ Muestra N°: ${muestra}\n┃ Lado: ${lado}\n┃ Espesor: ${espesor} mm\n┃\n┃ ⚖️ *PESOS*\n┣━━━━━━━━━━━━━━━━━━━━━━━━━━\n┃ Peso Aire: ${pAire} g\n┃ Peso Sumerg.: ${pSum} g\n┃ Peso S.S.S.: ${pSSS} g\n┃ Volumen: ${volumen.toFixed(1)} cm³\n┃\n┃ 📊 *RESULTADOS*\n┣━━━━━━━━━━━━━━━━━━━━━━━━━━\n┃ Densidad: **${densidad.toFixed(0)} Kg/m³**\n┃ Estabilidad: ${estab} Kg\n┃ Fluencia: ${fluencia} mm\n┃ Relación E/F: **${relacionEF.toFixed(1)}**\n┗━━━━━━━━━━━━━━━━━━━━━━━━━━┛\n\n💾 _Guardado exitosamente._`, { parse_mode: 'Markdown' });
            } catch (e) {
                console.error(e);
                ctx.reply('❌ Error guardando.');
            }
            delete session[ctx.chat.id];
        }
    }

    // -------------------------------------------------------------------------
    // FLUJO: ASFALTOS - ABSON (PASO A PASO)
    // -------------------------------------------------------------------------
    if (estado.flow === 'ASF_ABSON') {
        if (estado.step === 'PEDIR_PROG_A') {
            estado.datos.prog = ctx.message.text;
            estado.step = 'PEDIR_LADO_ABSON';
            return ctx.reply('🔄 *Lado*\n\nSeleccioná el lado:', 
                { parse_mode: 'Markdown', 
                  ...Markup.inlineKeyboard([
                      [Markup.button.callback('➡️ Derecho (D)', 'lado_abson_D')],
                      [Markup.button.callback('⬅️ Izquierdo (I)', 'lado_abson_I')]
                  ])
                });
        }

        if (estado.step === 'PEDIR_P_FILTRO_A') {
            estado.datos.pFiltro = parseFloat(ctx.message.text);
            if (isNaN(estado.datos.pFiltro)) return ctx.reply('❌ Solo números.');
            estado.step = 'PEDIR_P_MUESTRA_A';
            return ctx.reply('⚖️ *Peso de Muestra*\n\nIngresá el peso de la muestra (grs).\nEj: 1000', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'PEDIR_P_MUESTRA_A') {
            estado.datos.pMuestra = parseFloat(ctx.message.text);
            if (isNaN(estado.datos.pMuestra)) return ctx.reply('❌ Solo números.');
            estado.step = 'PEDIR_TARA_ASFALTO_A';
            return ctx.reply('🧫 *Tara + Asfalto*\n\nIngresá el peso de tara + asfalto (grs).\nEj: 250', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'PEDIR_TARA_ASFALTO_A') {
            estado.datos.taraMasAsfalto = parseFloat(ctx.message.text);
            if (isNaN(estado.datos.taraMasAsfalto)) return ctx.reply('❌ Solo números.');
            estado.step = 'PEDIR_TARA_A';
            return ctx.reply('📦 *Tara (vacía)*\n\nIngresá el peso de la tara vacía (grs).\nEj: 200', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'PEDIR_TARA_A') {
            const tara = parseFloat(ctx.message.text);
            if (isNaN(tara)) return ctx.reply('❌ Solo números.');

            const { prog, lado, pFiltro, pMuestra, taraMasAsfalto } = estado.datos;
            const asfaltoGr = taraMasAsfalto - tara;
            const porcentajeAsfalto = (asfaltoGr / pMuestra) * 100;

            try {
                const doc = new GoogleSpreadsheet(SHEET_IDS['ASFALTOS'], serviceAccountAuth);
                await doc.loadInfo();
                const sheet = doc.sheetsByIndex[1];

                await sheet.addRow({
                    'Fecha': new Date().toLocaleDateString(), 'Progresiva': prog, 'Lado': lado,
                    'Peso Filtro (grs)': pFiltro, 'Peso Muestra (grs)': pMuestra,
                    'Tara + Asfalto (grs)': taraMasAsfalto, 'Tara (grs)': tara,
                    'Asfalto (grs)': asfaltoGr.toFixed(2), '% Asfalto': porcentajeAsfalto.toFixed(2)
                });

                ctx.reply(`🧪 *Extracción Abson - Resultados*\n\n┏━━━━━━━━━━━━━━━━━━━━━━━━━━┓\n┃ 📍 *IDENTIFICACIÓN*\n┣━━━━━━━━━━━━━━━━━━━━━━━━━━\n┃ Progresiva: ${prog}\n┃ Lado: ${lado}\n┃\n┃ ⚖️ *PESOS*\n┣━━━━━━━━━━━━━━━━━━━━━━━━━━\n┃ Peso Filtro: ${pFiltro} g\n┃ Peso Muestra: ${pMuestra} g\n┃ Tara + Asfalto: ${taraMasAsfalto} g\n┃ Tara vacía: ${tara} g\n┃\n┃ 📊 *RESULTADOS*\n┣━━━━━━━━━━━━━━━━━━━━━━━━━━\n┃ Asfalto Extraído: ${asfaltoGr.toFixed(2)} g\n┃ % Asfalto: **${porcentajeAsfalto.toFixed(2)}%**\n┗━━━━━━━━━━━━━━━━━━━━━━━━━━┛\n\n💾 _Guardado exitosamente._`, { parse_mode: 'Markdown' });
            } catch (e) {
                console.error(e);
                ctx.reply('❌ Error guardando.');
            }
            delete session[ctx.chat.id];
        }
    }

    // -------------------------------------------------------------------------
    // FLUJO: ASFALTOS - DENSIDADES TESTIGOS (PASO A PASO)
    // -------------------------------------------------------------------------
    if (estado.flow === 'ASF_DENSIDAD') {
        if (estado.step === 'PEDIR_DENSIDAD_MARSHALL') {
            estado.datos.densMarshall = parseFloat(ctx.message.text);
            if (isNaN(estado.datos.densMarshall)) return ctx.reply('❌ Solo números.');
            estado.step = 'PEDIR_PROG_T';
            return ctx.reply('📍 *Progresiva*\n\nIngresá la progresiva.\nEj: 12500', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'PEDIR_PROG_T') {
            estado.datos.prog = ctx.message.text;
            estado.step = 'PEDIR_LADO_TESTIGO';
            return ctx.reply('🔄 *Lado*\n\nSeleccioná el lado:', 
                { parse_mode: 'Markdown', 
                  ...Markup.inlineKeyboard([
                      [Markup.button.callback('➡️ Derecho (D)', 'lado_testigo_D')],
                      [Markup.button.callback('⬅️ Izquierdo (I)', 'lado_testigo_I')]
                  ])
                });
        }

        if (estado.step === 'PEDIR_TESTIGO_N') {
            estado.datos.testigo = ctx.message.text;
            estado.step = 'PEDIR_ESPESOR_T';
            return ctx.reply('📏 *Espesor*\n\nIngresá el espesor del testigo (mm).\nEj: 50', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'PEDIR_ESPESOR_T') {
            estado.datos.espesor = parseFloat(ctx.message.text);
            if (isNaN(estado.datos.espesor)) return ctx.reply('❌ Solo números.');
            estado.step = 'PEDIR_P_AIRE_T';
            return ctx.reply('⚪ *Peso en Aire*\n\nIngresá el peso en aire (grs).\nEj: 1200', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'PEDIR_P_AIRE_T') {
            estado.datos.pAire = parseFloat(ctx.message.text);
            if (isNaN(estado.datos.pAire)) return ctx.reply('❌ Solo números.');
            estado.step = 'PEDIR_P_SUMERG_T';
            return ctx.reply('🌊 *Peso Sumergido*\n\nIngresá el peso sumergido (grs).\nEj: 680', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'PEDIR_P_SUMERG_T') {
            estado.datos.pSum = parseFloat(ctx.message.text);
            if (isNaN(estado.datos.pSum)) return ctx.reply('❌ Solo números.');
            estado.step = 'PEDIR_P_SSS_T';
            return ctx.reply('💧 *Peso S.S.S.*\n\nIngresá el peso S.S.S. (grs).\nEj: 1205', { parse_mode: 'Markdown' });
        }

        if (estado.step === 'PEDIR_P_SSS_T') {
            const pSSS = parseFloat(ctx.message.text);
            if (isNaN(pSSS)) return ctx.reply('❌ Solo números.');

            const { prog, lado, testigo, espesor, pAire, pSum } = estado.datos;
            const volumen = pSSS - pSum;
            const densTestigo = (pAire / volumen) * 1000;
            const compactacion = (densTestigo / estado.datos.densMarshall) * 100;
            const estadoFinal = compactacion >= 97 ? '✅ APROBADO' : '❌ RECHAZADO';

            try {
                const doc = new GoogleSpreadsheet(SHEET_IDS['ASFALTOS'], serviceAccountAuth);
                await doc.loadInfo();
                const sheet = doc.sheetsByIndex[2];

                await sheet.addRow({
                    'Progresiva': prog, 'Lado': lado, 'Testigo N°': testigo, 'Espesor (mm)': espesor,
                    'Peso Aire (grs)': pAire, 'Peso Sumerg. (grs)': pSum, 'Peso S.S.S. (grs)': pSSS,
                    'Volumen (cm3)': volumen.toFixed(1), 'Densidad Testigo (Kg/m3)': densTestigo.toFixed(0),
                    'Densidad Marshall (Kg/m3)': estado.datos.densMarshall, '% Compactacion': compactacion.toFixed(1),
                    'Observaciones': estadoFinal
                });

                ctx.reply(`🚜 *Densidad de Testigo - Resultados*\n\n┏━━━━━━━━━━━━━━━━━━━━━━━━━━┓\n┃ 📍 *IDENTIFICACIÓN*\n┣━━━━━━━━━━━━━━━━━━━━━━━━━━\n┃ Progresiva: ${prog}\n┃ Lado: ${lado}\n┃ Testigo N°: ${testigo}\n┃ Espesor: ${espesor} mm\n┃\n┃ ⚖️ *PESOS*\n┣━━━━━━━━━━━━━━━━━━━━━━━━━━\n┃ Peso Aire: ${pAire} g\n┃ Peso Sumerg.: ${pSum} g\n┃ Peso S.S.S.: ${pSSS} g\n┃ Volumen: ${volumen.toFixed(1)} cm³\n┃\n┃ 📊 *RESULTADOS*\n┣━━━━━━━━━━━━━━━━━━━━━━━━━━\n┃ Dens. Testigo: **${densTestigo.toFixed(0)} Kg/m³**\n┃ Dens. Marshall: ${estado.datos.densMarshall} Kg/m³\n┃ Compactación: **${compactacion.toFixed(1)}%**\n┃\n┃ Estado: ${estadoFinal}\n┗━━━━━━━━━━━━━━━━━━━━━━━━━━┛\n\n💾 _Guardado exitosamente._`, { parse_mode: 'Markdown' });
            } catch (e) {
                console.error(e);
                ctx.reply('❌ Error guardando.');
            }
            delete session[ctx.chat.id];
        }
    }
});

bot.launch();
console.log('🤖 VialBot Iniciado y Listo...');

process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));