// Christmas theme: falling snow on the home page, with a top-bar toggle.
(() => {
    const root = document.documentElement;
    const style = document.createElement("style");
    style.textContent = `
        html[data-christmas] { --accent: #e5636a; --accent-strong: #c23b47; --cyan: #5fc58c; }
        .snow { position: fixed; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 50; }
        .snow[hidden] { display: none; }
        html[data-christmas] :is(.search-submit, .brand-mark) { background: linear-gradient(135deg, #d9535c, #a92f3b); }
        html[data-christmas] #heroTitle span { background-image: linear-gradient(90deg, #e5636a, #3fae72); }`;
    const canvas = document.createElement("canvas");
    canvas.className = "snow";
    canvas.setAttribute("aria-hidden", "true");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "icon-button";
    button.textContent = "🎄";
    button.title = "Christmas theme";
    button.setAttribute("aria-label", button.title);
    document.head.append(style);
    document.body.append(canvas);
    document.querySelector(".topbar-actions").append(button);

    const context = canvas.getContext("2d");
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const flakes = Array.from({ length: 110 }, () => ({
        x: Math.random(), y: Math.random(), size: 1 + Math.random() * 2.2,
        speed: 0.0005 + Math.random() * 0.001, phase: Math.random() * 6.28
    }));
    let on = false;
    let frame = 0;

    function draw(time) {
        // While browsing, hide the canvas and skip all drawing.
        const home = document.getElementById("proxyView").hidden;
        canvas.hidden = !home;
        const width = innerWidth;
        const height = innerHeight;
        if (home) {
            if (canvas.width !== width || canvas.height !== height) {
                canvas.width = width;
                canvas.height = height;
            }
            context.clearRect(0, 0, width, height);
            context.fillStyle = root.dataset.theme === "light" ? "#8aaad0" : "#ffffff";
            context.globalAlpha = 0.7;
            for (const flake of flakes) {
                if (!still) flake.y = (flake.y + flake.speed) % 1;
                context.beginPath();
                context.arc(flake.x * width + Math.sin(time / 1500 + flake.phase) * 12, flake.y * height, flake.size, 0, 6.29);
                context.fill();
            }
        }
        frame = requestAnimationFrame(draw);
    }

    function set(value) {
        on = value;
        root.toggleAttribute("data-christmas", on);
        canvas.hidden = !on;
        button.setAttribute("aria-pressed", String(on));
        cancelAnimationFrame(frame);
        if (on) frame = requestAnimationFrame(draw);
    }

    button.addEventListener("click", () => {
        set(!on);
        try { localStorage.setItem("willow.christmas", String(on)); } catch {}
    });
    let saved = null;
    try { saved = localStorage.getItem("willow.christmas"); } catch {}
    set(saved !== "false");
})();
