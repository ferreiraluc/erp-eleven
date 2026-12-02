// Windows driver printing. PDF decoding stays in Windows.Data.Pdf; no shell viewer.
using System;
using System.IO;
using System.Drawing;
using System.Drawing.Printing;
using System.Drawing.Drawing2D;

public sealed class ElevenDocumentPage {
    public string Path;
    public float Width;
    public float Height;
}

public static class ElevenDocumentPrinter {
    // All dimensions here are hundredths of an inch, as used by the printer driver.
    public static RectangleF Fit(float width, float height, RectangleF printable) {
        if (width <= 0 || height <= 0 || printable.Width <= 0 || printable.Height <= 0)
            throw new ArgumentException("Invalid page dimensions");
        float scale = Math.Min(1f, Math.Min(printable.Width / width, printable.Height / height));
        float w = width * scale, h = height * scale;
        return new RectangleF(printable.X + (printable.Width - w) / 2,
            printable.Y + (printable.Height - h) / 2, w, h);
    }

    public static void Draw(Graphics graphics, ElevenDocumentPage page, RectangleF printable,
                            float hardMarginX, float hardMarginY) {
        var state = graphics.Save();
        try {
            graphics.PageUnit = GraphicsUnit.Display;
            graphics.TranslateTransform(-hardMarginX, -hardMarginY);
            graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
            using (var image = Image.FromFile(page.Path)) {
                graphics.DrawImage(image, Fit(page.Width, page.Height, printable));
            }
        } finally { graphics.Restore(state); }
    }

    public static PrintDocument Create(string printer, string jobId, ElevenDocumentPage[] pages) {
        Guid.Parse(jobId);
        if (pages == null || pages.Length < 1 || pages.Length > 30) throw new ArgumentException("Invalid page count");
        foreach (var page in pages) {
            if (page.Width <= 0 || page.Height <= 0 || !File.Exists(page.Path))
                throw new ArgumentException("Invalid rendered page");
        }
        var document = new PrintDocument();
        try {
            document.PrinterSettings.PrinterName = printer;
            if (!document.PrinterSettings.IsValid) throw new InvalidPrinterException(document.PrinterSettings);
            document.DocumentName = "ELEVEN - " + jobId;
            document.PrintController = new StandardPrintController();
            document.OriginAtMargins = false;
            document.PrinterSettings.Copies = 1;
            document.PrinterSettings.Collate = false;
            document.PrinterSettings.Duplex = Duplex.Simplex;
            document.PrinterSettings.PrintRange = PrintRange.AllPages;
            document.PrinterSettings.PrintToFile = false;
            PaperSize a4 = null;
            foreach (PaperSize paper in document.PrinterSettings.PaperSizes) {
                if (paper.RawKind == (int)PaperKind.A4) { a4 = paper; break; }
            }
            if (a4 == null) throw new InvalidOperationException("Configure A4 in the printer driver");
            document.DefaultPageSettings.PaperSize = a4;
            document.DefaultPageSettings.Color = false;
            document.DefaultPageSettings.Margins = new Margins(0, 0, 0, 0);
            int index = 0;
            document.BeginPrint += delegate { index = 0; };
            document.QueryPageSettings += delegate(object sender, QueryPageSettingsEventArgs e) {
                e.PageSettings.Landscape = pages[index].Width > pages[index].Height;
            };
            document.PrintPage += delegate(object sender, PrintPageEventArgs e) {
                Draw(e.Graphics, pages[index], e.PageSettings.PrintableArea,
                    e.PageSettings.HardMarginX, e.PageSettings.HardMarginY);
                index++;
                e.HasMorePages = index < pages.Length;
            };
            return document;
        } catch { document.Dispose(); throw; }
    }
}
