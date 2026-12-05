const mongoose = require("mongoose");

const AUTH_PROVIDERS = ["LOCAL", "GOOGLE", "LOCAL_AND_GOOGLE"];

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Name is required"],
      trim: true,
      minlength: 2,
      maxlength: 80
    },
    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
      lowercase: true,
      trim: true
    },
    passwordHash: {
      type: String,
      default: null,
      required: [
        function () {
          return this.authProvider === "LOCAL" || this.authProvider === "LOCAL_AND_GOOGLE";
        },
        "Password hash is required for password-authenticated accounts"
      ]
    },
    authProvider: {
      type: String,
      enum: AUTH_PROVIDERS,
      default: "LOCAL"
    },
    googleId: {
      type: String,
      default: null,
      trim: true
    },
    emailVerified: {
      type: Boolean,
      default: false
    },
    avatarUrl: {
      type: String,
      default: "",
      trim: true
    },
    isDemoPersona: {
      type: Boolean,
      default: false
    },
    isLabPersona: {
      type: Boolean,
      default: false
    }
  },
  {
    timestamps: true
  }
);

userSchema.index(
  { googleId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      googleId: { $type: "string" }
    }
  }
);

module.exports = mongoose.model("User", userSchema);
module.exports.AUTH_PROVIDERS = AUTH_PROVIDERS;
