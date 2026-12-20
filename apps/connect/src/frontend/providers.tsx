import { Heading, SectionMessage, Text } from "@forge/react";
import type { AdminState } from "../admin/resolver.ts";

const ProviderStatus = ({ name, missing }: { name: string; missing: string[] }) =>
  missing.length === 0 ? (
    <SectionMessage appearance="success" title={`${name}: ready`}>
      <Text>Every key is set.</Text>
    </SectionMessage>
  ) : (
    <SectionMessage appearance="warning" title={`${name}: not set up`}>
      <Text>
        Missing {missing.join(", ")}. Set them with forge variables set --encrypt, then deploy
        again.
      </Text>
    </SectionMessage>
  );

/** Which outside services have their keys. */
export const Providers = ({ missing }: { missing: AdminState["missing"] }) => (
  <>
    <Heading as="h2">Providers</Heading>
    <ProviderStatus name="Supplier calls (Retell)" missing={missing.retell} />
    <ProviderStatus name="Tracking checks" missing={missing.tracking} />
    <ProviderStatus name="Risk radar (Exa)" missing={missing.radar} />
  </>
);
