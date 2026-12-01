/* =====================================================================
   CSV EXPORT (backend/utils/csv.js)
   Turns a list of rows into a CSV file that opens in Excel / Google Sheets.
   Cells starting with = + - @ get a ' in front, so a spreadsheet never runs
   them as a formula (a known trick to attack people who open exports).
   ===================================================================== */
function cell(value) {
    let textValue = "";
    if (value !== undefined && value !== null) {
        if (typeof value === "object") {
            textValue = JSON.stringify(value);
        } else {
            textValue = String(value);
        }
    }
    if (/^[=+\-@\t\r]/.test(textValue)) {
        textValue = "'" + textValue;
    }
    return '"' + textValue.replace(/"/g, '""') + '"';
}

// columns: [{ key: "full_name", label: "Name" }, ...]
function toCsv(rows, columns) {
    const lines = [columns.map(function (column) { return cell(column.label); }).join(",")];
    rows.forEach(function (row) {
        lines.push(columns.map(function (column) { return cell(row[column.key]); }).join(","));
    });
    return "\uFEFF" + lines.join("\r\n");   // \uFEFF tells Excel the file is UTF-8 (so ₹ shows correctly)
}

function sendCsv(res, fileName, rows, columns) {
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="' + fileName + '"');
    res.send(toCsv(rows, columns));
}

module.exports = {
    toCsv: toCsv,
    sendCsv: sendCsv
};
