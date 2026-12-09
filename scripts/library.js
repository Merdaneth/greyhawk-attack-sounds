import {ID, normalize, safePath} from "./core.js";

const escape = text => String(text ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);

export function registerLibrary(api) {
  class SoundLibrary extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = {id:"greyhawk-sound-library", window:{title:"Greyhawk Attack Sounds · Library"}, position:{width:760,height:700}, classes:["greyhawk-sounds"], tag:"section"};
    async _renderHTML() {
      const entries = Object.entries(api.pools()).sort((a,b) => a[1].label.localeCompare(b[1].label));
      const rules = game.settings.get(ID,"itemOverrides");
      const el = document.createElement("div");
      el.className = "gas-library";
      el.innerHTML = `
        <header class="gas-intro"><span class="gas-eyebrow">GREYHAWK · SOUND LIBRARY</span><h2>Give every action a voice.</h2>
        <p>Brief cues for weapons and magic. Alternatives cycle before repeating. Previews play only for you.</p></header>
        <section class="gas-pack"><h3>Private sound pack</h3><p>Extract your private pack ZIP, then select all its OGG files. Audio is uploaded to this Foundry server and kept outside the module folder so updates preserve it. Existing files are skipped.</p>
        <div class="gas-buttons"><button type="button" data-upload-pack>Upload private sound pack</button><button type="button" data-check-pack>Check installed sounds</button></div>
        <input type="file" multiple accept=".ogg,audio/ogg" data-pack-files hidden aria-label="Private sound pack OGG files"><output data-pack-status role="status" aria-live="polite">Audio is supplied separately from the public GitHub module.</output></section>
        <label class="gas-search">Find a sound pool<input type="search" placeholder="Bow, fire, healing…" aria-label="Find a sound pool"></label>
        <div class="gas-pools">${entries.map(([key,pool]) => `<details data-pool="${escape(key)}"><summary><span>${escape(pool.label)}</span><small>${pool.files.length} take${pool.files.length===1?"":"s"}</small></summary>
          <div class="gas-pool-body"><div class="gas-buttons"><button type="button" data-preview="${escape(key)}"><i class="fas fa-play"></i> Preview next</button><button type="button" data-stop>Stop preview</button></div>
          <label>Foundry file paths · one per line<textarea rows="3" data-files="${escape(key)}" spellcheck="false">${escape(pool.files.join("\n"))}</textarea></label>
          <div class="gas-buttons"><button type="button" data-save="${escape(key)}">Save paths</button><button type="button" data-reset="${escape(key)}">Restore defaults</button></div></div></details>`).join("")}</div>
        <section class="gas-rules"><h3>Item overrides</h3><p>Match an exact item name or D&D identifier. Identifiers also cover renamed weapons. Use “Silent” to disable a particular item.</p>
        <div class="gas-rule-form"><input aria-label="Item name or identifier" placeholder="e.g. Oathbow or fire-bolt"><select aria-label="Override sound pool"><option value="silent">Silent</option>${entries.map(([key,pool])=>`<option value="${escape(key)}">${escape(pool.label)}</option>`).join("")}</select><button type="button" data-add-rule>Add</button></div>
        <ul>${Object.entries(rules).map(([name,pool])=>`<li><span>${escape(name)} → ${escape(api.pools()[pool]?.label ?? pool)}</span><button type="button" data-remove="${escape(name)}" aria-label="Remove override for ${escape(name)}">Remove</button></li>`).join("")}</ul></section>
        <footer>Volume and personal mute are in Game Settings → Greyhawk Attack Sounds. Audio follows the Interface channel.</footer>`;
      return el;
    }
    _replaceHTML(result, content) { content.replaceChildren(result); }
    async _onRender(context, options) {
      await super._onRender(context, options);
      this.renderAbort?.abort();
      this.renderAbort = new AbortController();
      const root = this.element;
      const packStatus = root.querySelector("[data-pack-status]");
      const packInput = root.querySelector("[data-pack-files]");
      packInput.addEventListener("change", async () => {
        if (!packInput.files.length) return;
        const controls = root.querySelectorAll("button");
        controls.forEach(button=>button.disabled=true);
        try {
          const result = await api.uploadPack(packInput.files, progress => {
            packStatus.textContent = `Processing ${progress.done}/${progress.total}: ${progress.uploaded} uploaded, ${progress.skipped} already present…`;
          });
          packStatus.textContent = `${result.installed}/${result.total} sounds installed. ${result.uploaded} uploaded; ${result.skipped} already present.${result.missing.length ? " Select the remaining OGG files to complete the pack." : " Ready to play."}`;
        } catch (error) { packStatus.textContent=error.message; ui.notifications.error(error.message); }
        finally {controls.forEach(button=>button.disabled=false);packInput.value="";}
      });
      root.querySelector("input[type=search]").addEventListener("input", event => {
        for (const row of root.querySelectorAll("details")) row.hidden = !row.querySelector("summary").textContent.toLowerCase().includes(event.target.value.toLowerCase());
      });
      root.addEventListener("click", async event => {
        const button = event.target.closest("button");
        if (!button) return;
        try {
          if (button.hasAttribute("data-upload-pack")) packInput.click();
          if (button.hasAttribute("data-check-pack")) {
            const result = await api.inspectPack();
            packStatus.textContent = `${result.installed}/${result.total} sounds installed.${result.missing.length ? " Upload the private pack to complete the library." : " Ready to play."}`;
          }
          if (button.hasAttribute("data-stop")) await this.previewSound?.stop();
          if (button.dataset.preview) {
            await this.previewSound?.stop();
            const entry = api.pools()[button.dataset.preview];
            const count = this.previewIndices ??= {};
            const index = count[button.dataset.preview] ?? 0;
            if (!entry.files.length) throw new Error("This pool has no sound files.");
            this.previewSound = await api.playLocal(entry.files[index % entry.files.length]);
            packStatus.textContent = `Preview: ${entry.label} · ${entry.files[index % entry.files.length].split("/").at(-1)}`;
            count[button.dataset.preview] = index + 1;
          }
          if (button.dataset.save) {
            const key = button.dataset.save;
            const files = [...new Set(root.querySelector(`[data-files="${key}"]`).value.split("\n").map(p=>p.trim()).filter(Boolean))];
            if (files.some(p=>!safePath(p))) throw new Error("Use relative Foundry paths to OGG, MP3, WAV, WEBM or FLAC audio files.");
            const overrides = {...game.settings.get(ID,"poolOverrides"), [key]:{label:api.pools()[key].label, files}};
            await game.settings.set(ID,"poolOverrides",overrides);
            ui.notifications.info("Sound paths saved.");
            this.render({force:true});
          }
          if (button.dataset.reset) {
            const overrides = {...game.settings.get(ID,"poolOverrides")}; delete overrides[button.dataset.reset];
            await game.settings.set(ID,"poolOverrides",overrides); this.render({force:true});
          }
          if (button.hasAttribute("data-add-rule") || button.dataset.remove) {
            const rules = {...game.settings.get(ID,"itemOverrides")};
            if (button.dataset.remove) delete rules[button.dataset.remove];
            else {
              const name = normalize(root.querySelector(".gas-rule-form input").value);
              if (!name) throw new Error("Enter an item name or identifier.");
              rules[name] = root.querySelector(".gas-rule-form select").value;
            }
            await game.settings.set(ID,"itemOverrides",rules); this.render({force:true});
          }
        } catch (error) { ui.notifications.error(error.message); }
      }, {signal:this.renderAbort?.signal});
    }
    async close(options) { await this.previewSound?.stop(); return super.close(options); }
  }
  game.settings.registerMenu(ID,"library",{name:"Sound library and item overrides",label:"Open Sound Library",hint:"Preview alternatives, replace audio paths, and assign sounds to specific items.",icon:"fas fa-volume-high",type:SoundLibrary,restricted:true});
}
