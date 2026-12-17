// @ts-check
/**
 * @param {EventListenerOrEventListenerObject} midiMessageListener
 */
const setupMidiPorts = (midiMessageListener) => {
  /**
   * @type {MIDIOutput[]}
   */
  const selectedMidiOutputPorts = [];
  const midiPortsElement = document.getElementById('midi_ports');
  if( ! midiPortsElement ) {
    console.warn("Warning: No element with id 'midi_ports' found. MIDI IN/OUT port unavailable.");
    return selectedMidiOutputPorts;
  }
  if( ! window.isSecureContext ) {
    console.warn("Warning: Not in secure context - MIDI IN/OUT port unavailable. Please use HTTPS or localhost to use MIDI ports.");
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
   * @param {MIDIOutput} port
   */
  const removeOutputPort = (port) => {
    const i = selectedMidiOutputPorts.findIndex(p => p.id === port.id);
    i < 0 || selectedMidiOutputPorts.splice(i, 1);
  };
  const checkboxes = {
    /** @type {(port: MIDIPort) => HTMLInputElement | null} */
    get: (port) => midiPortsElement.querySelector(`input[value="${port.id}"]`),
    /** @param {MIDIPort} port */
    add: (port) => {
      if( checkboxes.get(port) ) return;
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.name = `midi_${port.type}`;
      cb.value = port.id;
      const label = document.createElement("label");
      label.appendChild(cb);
      const manufacturerText = port.manufacturer ? ` (${port.manufacturer})` : "";
      label.appendChild(document.createTextNode(`${port.name}${manufacturerText}`));
      document.getElementById(cb.name)?.appendChild(label);
      if( isMIDIInput(port) ) {
        cb.addEventListener("change", () => {
          cb.checked ?
            port.addEventListener("midimessage", midiMessageListener) :
            port.removeEventListener("midimessage", midiMessageListener);
        });
      } else if( isMIDIOutput(port) ) {
        cb.addEventListener("change", () => {
          cb.checked ? selectedMidiOutputPorts.push(port) : removeOutputPort(port);
        });
      }
    },
    /** @param {MIDIPort} port */
    remove: (port) => {
      if( isMIDIInput(port) ) {
          port.removeEventListener("midimessage", midiMessageListener);
      } else if( isMIDIOutput(port) ) {
          removeOutputPort(port);
      };
      checkboxes.get(port)?.closest("label")?.remove();
    },
  };
  let isRequestingMIDIAccess = false;
  /** @type {MIDIAccess | undefined} */
  let midiAccess;
  const midiPortsDetailsElement = /** @type {HTMLDetailsElement | null} */ (document.getElementById('midi_ports_details'));
  const midiPortErrorMessageElement = document.getElementById('midi_port_error_message');
  const midiPortsStatusElement = document.getElementById('midi_ports_status');
  midiPortsElement.remove();
  midiPortErrorMessageElement?.remove();
  midiPortsDetailsElement?.addEventListener("toggle", () => {
    if( !midiPortsDetailsElement.open ) {
      midiPortErrorMessageElement?.remove();
      return;
    }
    if( midiAccess || isRequestingMIDIAccess ) {
      return;
    }
    isRequestingMIDIAccess = true;
    navigator.requestMIDIAccess({
      sysex: true,
      software: false,
    }).then(access => {
      midiAccess = access;
      midiPortsStatusElement?.classList.add("active");
      midiPortsDetailsElement.appendChild(midiPortsElement);
      access.inputs.forEach(checkboxes.add);
      access.outputs.forEach(checkboxes.add);
      access.addEventListener("statechange", ({ port }) => {
        switch(port?.state) {
          case "connected": // USB MIDI plugged
            checkboxes.add(port);
            break;
          case "disconnected": // USB MIDI unplugged
            checkboxes.remove(port);
            break;
        }
      });
    }).catch(msg => {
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
