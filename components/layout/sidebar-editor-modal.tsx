"use client";

import { Modal } from "@/components/ui";
import type { ProductId } from "@/lib/org-product";
import { SidebarEditorPanel } from "@/components/layout/sidebar-editor-panel";

interface SidebarEditorModalProps {
  open: boolean;
  onClose: () => void;
  product: ProductId;
  unreadCount?: number;
  hasGreekMembership?: boolean;
}

export function SidebarEditorModal({
  open,
  onClose,
  product,
  unreadCount = 0,
  hasGreekMembership = false,
}: SidebarEditorModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Customize your menu"
      description="Choose which pages show, and in what order."
      size="lg"
    >
      <SidebarEditorPanel
        product={product}
        unreadCount={unreadCount}
        hasGreekMembership={hasGreekMembership}
        compact
      />
    </Modal>
  );
}
