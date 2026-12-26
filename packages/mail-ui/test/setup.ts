import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";

// Pierwszy ekran w pliku rysuje się na serwerze CI około sekundy, czyli tyle, ile domyślny limit czekania.
configure({ asyncUtilTimeout: 4000 });

// Edytor przewija do kursora, a jsdom nie zna położenia tekstu na ekranie.
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

afterEach(() => cleanup());
