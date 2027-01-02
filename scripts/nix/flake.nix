{
  description = "Jovie CI content-addressed test input graphs (JOV-18682 pilot). Stock Nix; Node planner in scripts/lib is authoritative for digest parity in CI until nix eval is wired into workflows.";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-24.11";
  };

  outputs = { self, nixpkgs }:
    let
      forAll = nixpkgs.lib.genAttrs [ "x86_64-linux" "aarch64-linux" "aarch64-darwin" "x86_64-darwin" ];
    in
    {
      packages = forAll (system:
        let pkgs = import nixpkgs { inherit system; };
            manifest = builtins.fromJSON (builtins.readFile ../lib/ci-nix-test-jobs.manifest.json);
        in
        {
          ci-test-manifest = pkgs.writeText "ci-nix-test-jobs.manifest.json"
            (builtins.toJSON manifest);

          ci-nix-plan = pkgs.writeShellScriptBin "ci-nix-plan" ''
            exec ${pkgs.nodejs_22}/bin/node ${../ci-nix-test-selection.mjs} plan "$@"
          '';

          ci-nix-fixtures = pkgs.writeShellScriptBin "ci-nix-fixtures" ''
            exec ${pkgs.nodejs_22}/bin/node ${../ci-nix-test-selection.mjs} check-fixtures
          '';
        }
      );

      apps = forAll (system:
        let packages = self.packages.${system};
        in {
          ci-nix-plan = {
            type = "app";
            program = "${packages.ci-nix-plan}/bin/ci-nix-plan";
          };
          ci-nix-fixtures = {
            type = "app";
            program = "${packages.ci-nix-fixtures}/bin/ci-nix-fixtures";
          };
        }
      );
    };
}