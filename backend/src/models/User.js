import mongoose from "mongoose";
import bcrypt from "bcryptjs";

/** Un compte : chacun retrouve ses compositions en se connectant (même modèle qu'au TP1). */
const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 40 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 120 },
    // select: false : le hash n'est jamais renvoyé, sauf si on le demande avec select("+passwordHash").
    passwordHash: { type: String, required: true, select: false },
  },
  { timestamps: true },
);

/**
 * `password` n'est pas stocké : le setter le garde en mémoire le temps que
 * le hook pre("validate") le transforme en hash bcrypt.
 */
userSchema.virtual("password").set(function (value) {
  this._plainPassword = value;
});

userSchema.pre("validate", async function () {
  if (this.isNew && this._plainPassword) {
    this.passwordHash = await bcrypt.hash(this._plainPassword, 10);
  }
});

/** Compare un mot de passe reçu avec le hash stocké. */
userSchema.methods.verifyPassword = function (value) {
  return bcrypt.compare(value, this.passwordHash);
};

/** Les seuls champs qu'une réponse HTTP peut exposer. */
userSchema.methods.toPublic = function () {
  return { id: this.id, name: this.name, email: this.email, createdAt: this.createdAt };
};

export const User = mongoose.model("User", userSchema);
