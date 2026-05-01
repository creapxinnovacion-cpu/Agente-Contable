import fs from 'fs';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

async function extract() {
    const data = new Uint8Array(fs.readFileSync('c:\\Users\\ale_d\\Documents\\Creapx\\2026\\Contable-F14\\97A775AC-029B-4F9B-921C-027F7EDAD386.pdf'));
    const doc = await pdfjsLib.getDocument(data).promise;
    let fullText = "";
    for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const content = await page.getTextContent();
        fullText += content.items.map(item => item.str).join(" ") + " \n";
    }
    fs.writeFileSync('pdf_text.txt', fullText);
    console.log("Done");
}
extract();
