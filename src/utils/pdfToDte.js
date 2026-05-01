import * as pdfjsLib from 'pdfjs-dist';

// Configurar el worker de PDF.js para que funcione correctamente con Vite
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

/**
 * Lee un archivo PDF y extrae todo su texto
 * @param {File} file Archivo PDF
 * @returns {Promise<string>} Texto extraído
 */
async function extractTextFromPdf(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const typedarray = new Uint8Array(e.target.result);
        const pdf = await pdfjsLib.getDocument(typedarray).promise;
        let fullText = "";

        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i);
          const textContent = await page.getTextContent();
          const pageText = textContent.items.map(item => item.str).join(" ");
          fullText += pageText + " \n";
        }

        resolve(fullText);
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = (err) => reject(err);
    reader.readAsArrayBuffer(file);
  });
}

/**
 * Procesa el texto extraído del PDF y construye un JSON simulado 
 * que la función detectarTipoDTE y los mappers puedan entender.
 * @param {string} text Texto del PDF
 * @returns {object} JSON simulado del DTE
 */
function parseTextToDteJson(text) {
  // 1. Extraer identificadores básicos
  const codigoGeneracionMatch = text.match(/([A-Fa-f0-9]{8}-[A-Fa-f0-9]{4}-[A-Fa-f0-9]{4}-[A-Fa-f0-9]{4}-[A-Fa-f0-9]{12})/);
  const codigoGeneracion = codigoGeneracionMatch ? codigoGeneracionMatch[1].toUpperCase() : "";

  const numeroControlMatch = text.match(/(DTE-0[13]-[A-Z0-9]{8}-\d{15})/i);
  const numeroControl = numeroControlMatch ? numeroControlMatch[1].toUpperCase() : "";

  let tipoDte = "";
  if (numeroControl.includes("-01-")) tipoDte = "01"; // Factura Consumidor Final
  if (numeroControl.includes("-03-")) tipoDte = "03"; // Comprobante de Crédito Fiscal

  // 2. Extraer NITs
  let nitEmisor = "";
  let nitReceptor = "";

  // Heurística fuerte para PDFs del Ministerio de Hacienda (Sistema Gratuito)
  const docEmisorMatch = text.match(/Documento emisor:\s*([A-Za-z0-9-]+)/i);
  if (docEmisorMatch) nitEmisor = docEmisorMatch[1];

  const docReceptorMatch = text.match(/Documento receptor:\s*([A-Za-z0-9-]+)/i);
  if (docReceptorMatch) nitReceptor = docReceptorMatch[1];

  // Si no se encontró mediante la heurística fuerte, buscamos todos los NITs posibles
  // NIT con/sin guiones (14 dígitos) o DUI con/sin guiones (9 dígitos)
  if (!nitEmisor || !nitReceptor) {
    const nitRegex = /\b(\d{14}|\d{9}|\d{4}-\d{6}-\d{3}-\d{1}|\d{8}-\d{1})\b/g;
    const nitsEncontrados = [...text.matchAll(nitRegex)].map(m => m[1]);

    if (!nitEmisor) nitEmisor = nitsEncontrados.length > 0 ? nitsEncontrados[0] : "";
    
    // Si nitReceptor sigue vacío, tomamos el segundo NIT encontrado
    if (!nitReceptor) {
      // Intentar no repetir el mismo NIT
      const segundoNit = nitsEncontrados.find(n => n !== nitEmisor);
      nitReceptor = segundoNit || (nitsEncontrados.length > 1 ? nitsEncontrados[1] : "");
    }
  }

  // 3. Extraer Fecha (buscar formato DD/MM/YYYY, DD-MM-YYYY o YYYY-MM-DD)
  const fechaMatch = text.match(/(\d{2}\/\d{2}\/\d{4}|\d{2}-\d{2}-\d{4}|\d{4}-\d{2}-\d{2})/);
  let fecEmi = fechaMatch ? fechaMatch[1] : "";
  // Formatear a YYYY-MM-DD si viene como DD/MM/YYYY o DD-MM-YYYY
  if (fecEmi) {
    if (fecEmi.includes('/')) {
      const [dd, mm, yyyy] = fecEmi.split('/');
      fecEmi = `${yyyy}-${mm}-${dd}`;
    } else if (fecEmi.match(/^\d{2}-\d{2}-\d{4}$/)) {
      const [dd, mm, yyyy] = fecEmi.split('-');
      fecEmi = `${yyyy}-${mm}-${dd}`;
    }
  }

  // 4. Intentar encontrar Total a Pagar / Total Gravado / IVA
  
  // Buscar un número grande cerca de palabras "Total" o "Pagar"
  const totalPagarMatch = text.match(/(?:Monto Total de la Operaci[oó]n|TOTAL A PAGAR|TOTAL PAGAR|TOTAL FACTURA|Total a pagar)[\s\S]{0,30}?(?:USD|\$)\s*(\d{1,5}(?:,\d{3})*(?:\.\d{2})?)/i);
  let totalPagarStr = totalPagarMatch ? totalPagarMatch[1].replace(/,/g, '') : "0";
  let totalPagar = parseFloat(totalPagarStr) || 0;

  // Buscar IVA: buscamos "IVA 13%" o "IVA" seguido por un signo de dólar para evitar atrapar el "13" como monto
  const ivaMatch = text.match(/(?:IVA 13%|IVA)[\s\S]{0,15}?(?:USD|\$)\s*(\d{1,5}(?:,\d{3})*(?:\.\d{2})?)/i);
  let totalIvaStr = ivaMatch ? ivaMatch[1].replace(/,/g, '') : "0";
  let totalIva = parseFloat(totalIvaStr) || 0;

  // Buscar Sub-Total o Ventas Gravadas si no tenemos un Total Pagar claro
  // pero lo calcularemos desde Total Pagar - IVA para mantener cuadratura
  if (totalPagar === 0) {
     // Intento secundario si el total pagar falló
     const subTotalMatch = text.match(/(?:Sub-Total|Sumatoria de ventas|Total Gravado)[\s\S]{0,30}?(?:USD|\$)\s*(\d{1,5}(?:,\d{3})*(?:\.\d{2})?)/i);
     if (subTotalMatch) {
       let sub = parseFloat(subTotalMatch[1].replace(/,/g, ''));
       totalPagar = sub + totalIva;
     }
  }

  let totalGravada = totalPagar - totalIva;
  // Corrección si hay descuentos u otros ajustes que descuadren (solo para evitar negativos)
  if (totalGravada < 0) totalGravada = totalPagar;

  return {
    identificacion: {
      tipoDte: tipoDte,
      numeroControl: numeroControl,
      codigoGeneracion: codigoGeneracion,
      fechaEmision: fecEmi, // Se usan ambos para ser seguros en mapToCompras y mapToContribuyentes
      fecEmi: fecEmi
    },
    emisor: {
      nit: nitEmisor,
      nombre: "EMISOR EXTRAIDO DEL PDF", // Extraer nombre exacto es muy difícil con regex genérico
      nrc: "" // Se omiten campos difíciles de asegurar
    },
    receptor: {
      nit: nitReceptor,
      nombre: "RECEPTOR EXTRAIDO DEL PDF",
      numDocumento: "" 
    },
    resumen: {
      totalGravada: totalGravada.toFixed(2),
      subTotal: totalGravada.toFixed(2),
      totalExenta: "0.00",
      totalNoSuj: "0.00",
      totalIva: totalIva.toFixed(2),
      totalPagar: totalPagar.toFixed(2)
    }
  };
}

/**
 * Convierte un Archivo PDF en un JSON de DTE simulado
 * @param {File} file 
 * @returns {Promise<object>} JSON simulado
 */
export async function convertPdfToDteJson(file) {
  try {
    const text = await extractTextFromPdf(file);
    const simulatedJson = parseTextToDteJson(text);
    return simulatedJson;
  } catch (error) {
    console.error("Error al procesar el PDF:", error);
    throw error;
  }
}
