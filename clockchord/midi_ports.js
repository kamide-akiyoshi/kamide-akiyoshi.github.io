// @ts-check
/**
 * @param {EventListenerOrEventListenerObject} midiMessageListener
 */
const setupMidiPorts = (midiMessageListener) => {
  if( ! window.isSecureContext ) {
    console.warn("Warning: Not in secure context - Please use HTTPS or localhost to access MIDI IN/OUT ports.");
  }
  /**
   * @type {(port: MIDIPort) => port is MIDIInput}
   */
  const isMIDIInput = (port) => port.type === "input";
  /**
   * @type {(port: MIDIPort) => port is MIDIOutput}
   */
  const isMIDIOutput = (port) => port.type === "output";
  /**
   * @type {MIDIOutput[]}
   */
  const selectedMidiOutputPorts = [];
  /**
   * @param {MIDIOutput} port
   */
  const removeOutputPort = (port) => {
    const i = selectedMidiOutputPorts.findIndex(p => p.id === port.id);
    i < 0 || selectedMidiOutputPorts.splice(i, 1);
  };
  const midiPortsDetailsElement = /** @type {HTMLDetailsElement | null} */ (document.getElementById("midi_ports_details"));
  const midiPortsElement = midiPortsDetailsElement?.querySelector("#midi_ports");
  const midiInputElement = midiPortsElement?.querySelector("#midi_input");
  const midiOutputElement = midiPortsElement?.querySelector("#midi_output");
  const appendPortCheckbox = (/** @type {MIDIPort} */ port, /** @type {Element} */ parentElement) => {
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.value = port.id;
    const label = document.createElement("label");
    label.appendChild(cb);
    const m = port.manufacturer;
    const paren = m ? ` (${m})` : "";
    label.appendChild(document.createTextNode(`${port.name}${paren}`));
    parentElement.appendChild(label);
    return cb;
  };
  const portCheckboxes = {
    /** @type {(port: MIDIPort) => HTMLInputElement | null} */
    get: (port) => midiPortsElement?.querySelector(`input[value="${port.id}"]`) ?? null,
    /** @param {MIDIPort} port */
    add: (port) => {
      if( portCheckboxes.get(port) ) { // Already added
        return;
      }
      if( isMIDIInput(port) ) {
        if( midiInputElement ) {
          const cb = appendPortCheckbox(port, midiInputElement);
          cb.addEventListener("change", () => {
            cb.checked ?
              port.addEventListener("midimessage", midiMessageListener) :
              port.removeEventListener("midimessage", midiMessageListener);
          });
        } else {
          console.warn(`Warning: MIDI input element not found to add ${port.name}`);
        }
      } else if( isMIDIOutput(port) ) {
        if( midiOutputElement ) { 
          const cb = appendPortCheckbox(port, midiOutputElement);
          cb.addEventListener("change", () => {
            cb.checked ? selectedMidiOutputPorts.push(port) : removeOutputPort(port);
          });
        } else {
          console.warn(`Warning: MIDI output element not found to add ${port.name}`);
        }
      } else {
        console.warn(`Warning: Unknown MIDI port type ${port.type} for ${port.name}`);
      }
    },
    /** @param {MIDIPort} port */
    remove: (port) => {
      if( isMIDIInput(port) ) {
          port.removeEventListener("midimessage", midiMessageListener);
      } else if( isMIDIOutput(port) ) {
          removeOutputPort(port);
      } else {
        console.warn(`Warning: Unknown MIDI port type ${port.type} for ${port.name}`);
      }
      portCheckboxes.get(port)?.closest("label")?.remove();
    },
  };
  let isRequestingMIDIAccess = false;
  /** @type {MIDIAccess | undefined} */
  let midiAccess;
  const midiPortErrorMessageElement = document.getElementById('midi_port_error_message');
  const midiPortsStatusElement = document.getElementById('midi_ports_status');
  midiPortsElement?.remove();
  midiPortErrorMessageElement?.remove();
  midiPortsDetailsElement?.addEventListener("toggle", () => {
    if( !midiPortsDetailsElement.open ) { // After closed
      // Clean up the error message from requestMIDIAccess() if it was displayed
      midiPortErrorMessageElement?.remove();
      return;
    }
    // After opened
    if( midiAccess || isRequestingMIDIAccess ) {
      // Already MIDI access granted, or requesting, so do not request again
      return;
    }
    // Go to request MIDI access
    isRequestingMIDIAccess = true; // Prevent multiple requests
    navigator.requestMIDIAccess({
      sysex: true,
      software: false,
    }).then(access => { // Granted
      midiAccess = access;
      midiPortsStatusElement?.classList.add("active");
      midiPortsElement && midiPortsDetailsElement.appendChild(midiPortsElement);
      access.inputs.forEach(portCheckboxes.add);
      access.outputs.forEach(portCheckboxes.add);
      access.addEventListener("statechange", ({ port }) => {
        switch(port?.state) {
          case "connected": // USB MIDI plugged
            portCheckboxes.add(port);
            break;
          case "disconnected": // USB MIDI unplugged
            portCheckboxes.remove(port);
            break;
        }
      });
    }).catch(msg => { // Denied
      if( midiPortErrorMessageElement ) {
        midiPortsDetailsElement.appendChild(midiPortErrorMessageElement);
        midiPortErrorMessageElement.textContent = msg;
        return;
      }
      alert(msg);
      midiPortsDetailsElement.open = false;
    }).finally(() => {
      isRequestingMIDIAccess = false;
    });
  });
  return selectedMidiOutputPorts;
};
