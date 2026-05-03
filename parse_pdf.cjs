const fs = require('fs');
const pdf = require('pdf-parse');

async function extractText() {
    try {
        let dataBuffer = fs.readFileSync('c:\\Users\\ale_d\\Documents\\Creapx\\2026\\Contable-F14\\97A775AC-029B-4F9B-921C-027F7EDAD386.pdf');
        
        const data = await pdf(dataBuffer);
        fs.writeFileSync('pdf_text.txt', data.text);
        console.log("PDF text extracted successfully to pdf_text.txt");
    } catch (e) {
        console.error("Error reading PDF:", e);
    }
}

extractText();
