"use client";
import React, { useState } from "react";
import ControlPanel from "@/components/dashboard/ControlPanel";
import AgentWorkspace from "@/components/dashboard/AgentWorkspace";
import AuditLedger from "@/components/dashboard/AuditLedger";
import SettingsModal from "@/components/modals/SettingsModal";
import TokenStepper from "@/components/dashboard/TokenStepper";

import { Group as PanelGroup, Panel, Separator as PanelResizeHandle } from "react-resizable-panels";

export default function HomePage() {
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  return (
    <main className="h-screen w-screen bg-rzp-bg flex flex-col overflow-hidden text-rzp-text">
      {/* Navbar / Header Bar */}
      <header className="flex items-center justify-between px-6 py-4 bg-[#fbfaf7] border-b-4 border-double border-rzp-navy shrink-0">
        <div className="flex items-center space-x-3">
          
          <h1 className="text-lg font-semibold text-rzp-navy">
            SpendGate
            <span className="text-sm text-gray-600 ml-2 font-normal" style={{fontFamily:"inherit"}}>
              bounded spending for AI purchasing agents
            </span>
          </h1>
        </div>
        <div className="flex items-center space-x-4 text-sm text-gray-700">
          <span>Gateway: <strong className="font-semibold text-rzp-navy">active</strong></span>
          <span>Catalogue filter: <strong className="font-semibold text-rzp-navy">on</strong></span>
          <button
            onClick={() => setIsSettingsOpen(true)}
            className="px-3 py-1.5 text-sm text-rzp-navy bg-white hover:bg-gray-50 border border-gray-300 rounded transition-colors"
            title="Settings"
          >
            Settings
          </button>
        </div>
      </header>
      
      <SettingsModal isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} />

      <TokenStepper />

      {/* Main 3-Column Dashboard Area (Resizable) */}
      <div className="flex-1 p-4 min-h-0">
        <PanelGroup orientation="horizontal" className="h-full">
          {/* Left Column: Control & Red Team Suite (25%) */}
          <Panel defaultSize={25} minSize={15}>
            <section className="flex flex-col h-full min-h-0 pr-2">
              <ControlPanel />
            </section>
          </Panel>

          <PanelResizeHandle className="w-1.5 hover:bg-gray-200 active:bg-rzp-blue transition-colors cursor-col-resize rounded-full mx-1" />

          {/* Center Column: Dual Agent Workspace (45%) */}
          <Panel defaultSize={45} minSize={30}>
            <section className="flex flex-col h-full min-h-0 px-1">
              <AgentWorkspace />
            </section>
          </Panel>

          <PanelResizeHandle className="w-1.5 hover:bg-gray-200 active:bg-rzp-blue transition-colors cursor-col-resize rounded-full mx-1" />

          {/* Right Column: Live Audit & Verification Ledger (30%) */}
          <Panel defaultSize={30} minSize={20}>
            <section className="flex flex-col h-full min-h-0 pl-2">
              <AuditLedger />
            </section>
          </Panel>
        </PanelGroup>
      </div>
    </main>
  );
}
